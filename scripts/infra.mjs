#!/usr/bin/env node
// Local infrastructure (ClickHouse + Postgres) using plain `docker run`, so no compose plugin is needed.
// Usage: node scripts/infra.mjs up|down|status|reset
//
// `up` recreates a container whose configuration (image, mounts, ports, env, log options, restart
// policy) differs from what this script would create, e.g. one made by an older version of it or
// from a checkout that has since moved. The named data volume is kept; only `reset` deletes data.

import { execFileSync, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const PREFIX = 'clicklore';
/** Absolute host path of a file in scripts/clickhouse (bind mounts need absolute paths). */
const chFile = (path) => fileURLToPath(new URL(`./clickhouse/${path}`, import.meta.url));
const CH_ETC = '/etc/clickhouse-server';

// Docker's json-file log, capped. Both images log little to stdout (a few lines per start, see
// scripts/clickhouse/config.d/logger.xml), so this is insurance, not a working limit. The driver
// is explicit because the size options are specific to it.
const LOG = { driver: 'json-file', options: { 'max-size': '10m', 'max-file': '3' } };

// No restart policy: the containers run while you work on Clicklore and stay stopped after a
// reboot or `infra:down` (`unless-stopped` once kept ClickHouse running unattended for weeks).
const RESTART = 'no';

const services = [
  {
    name: `${PREFIX}-clickhouse`,
    image: 'clickhouse/clickhouse-server:26.3',
    volume: { name: `${PREFIX}-clickhouse-data`, target: '/var/lib/clickhouse' },
    binds: [
      { source: chFile('config.d/logger.xml'), target: `${CH_ETC}/config.d/logger.xml` },
      { source: chFile('config.d/system-logs.xml'), target: `${CH_ETC}/config.d/system-logs.xml` },
      {
        source: chFile('config.d/low-resources.xml'),
        target: `${CH_ETC}/config.d/low-resources.xml`,
      },
      {
        source: chFile('users.d/low-resources.xml'),
        target: `${CH_ETC}/users.d/low-resources.xml`,
      },
    ],
    ports: [
      { host: '127.0.0.1', hostPort: '7812', container: '8123/tcp' },
      { host: '127.0.0.1', hostPort: '7900', container: '9000/tcp' },
    ],
    env: {
      CLICKHOUSE_DB: 'clicklore',
      CLICKHOUSE_USER: 'clicklore',
      CLICKHOUSE_PASSWORD: 'clicklore',
      CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT: '1',
    },
    ulimits: { nofile: '262144:262144' },
    // Checked from the host: the image's first-run init server only listens inside the container,
    // so this only succeeds once the real server is up.
    ready: async () => {
      const res = await fetch('http://127.0.0.1:7812/?query=SELECT%201', {
        headers: { 'x-clickhouse-user': 'clicklore', 'x-clickhouse-key': 'clicklore' },
      }).catch(() => null);
      return res?.ok === true;
    },
  },
  {
    name: `${PREFIX}-postgres`,
    image: 'postgres:18-alpine',
    volume: { name: `${PREFIX}-postgres-data`, target: '/var/lib/postgresql' },
    binds: [],
    ports: [{ host: '127.0.0.1', hostPort: '7543', container: '5432/tcp' }],
    env: { POSTGRES_DB: 'clicklore', POSTGRES_USER: 'clicklore', POSTGRES_PASSWORD: 'clicklore' },
    ulimits: {},
    // TCP, not the unix socket: the first-run init server only listens on the socket.
    ready: async () =>
      tryDocker(['exec', `${PREFIX}-postgres`, 'pg_isready', '-h', '127.0.0.1', '-U', 'clicklore'])
        .status === 0,
  },
];

const docker = (args, opts = {}) =>
  execFileSync('docker', args, { encoding: 'utf8', ...opts }).trim();
const tryDocker = (args) => spawnSync('docker', args, { encoding: 'utf8' });

/** `docker inspect` of the container, or null when it does not exist. */
function inspect(name) {
  const r = tryDocker(['inspect', '--type', 'container', name]);
  return r.status === 0 ? JSON.parse(r.stdout)[0] : null;
}

function runArgs(s) {
  const args = ['run', '-d', '--name', s.name, '--restart', RESTART];
  args.push('-v', `${s.volume.name}:${s.volume.target}`);
  for (const b of s.binds) args.push('-v', `${b.source}:${b.target}:ro`);
  for (const p of s.ports) args.push('-p', `${p.host}:${p.hostPort}:${p.container}`);
  for (const [k, v] of Object.entries(s.env)) args.push('-e', `${k}=${v}`);
  for (const [k, v] of Object.entries(s.ulimits)) args.push('--ulimit', `${k}=${v}`);
  args.push('--log-driver', LOG.driver);
  for (const [k, v] of Object.entries(LOG.options)) args.push('--log-opt', `${k}=${v}`);
  args.push(s.image);
  return args;
}

/** How an existing container differs from what `runArgs` would create (empty: up to date). */
function drift(s, info) {
  const reasons = [];
  if (info.Config.Image !== s.image) reasons.push(`image ${info.Config.Image} -> ${s.image}`);

  const restart = info.HostConfig.RestartPolicy?.Name || 'no';
  if (restart !== RESTART) reasons.push(`restart policy ${restart} -> ${RESTART}`);

  const log = info.HostConfig.LogConfig ?? {};
  const logOk =
    log.Type === LOG.driver && Object.entries(LOG.options).every(([k, v]) => log.Config?.[k] === v);
  if (!logOk) reasons.push('log options');

  const want = [
    `volume ${s.volume.name} -> ${s.volume.target}`,
    ...s.binds.map((b) => `bind ${b.source} -> ${b.target} (ro)`),
  ];
  const have = (info.Mounts ?? []).map((m) =>
    m.Type === 'volume'
      ? `volume ${m.Name} -> ${m.Destination}`
      : `${m.Type} ${m.Source} -> ${m.Destination}${m.RW ? '' : ' (ro)'}`,
  );
  for (const m of want) if (!have.includes(m)) reasons.push(`missing mount: ${m}`);
  for (const m of have) if (!want.includes(m)) reasons.push(`unexpected mount: ${m}`);

  const bindings = info.HostConfig.PortBindings ?? {};
  const ports = Object.entries(bindings).flatMap(([container, list]) =>
    (list ?? []).map((b) => `${b.HostIp}:${b.HostPort}:${container}`),
  );
  const wantPorts = s.ports.map((p) => `${p.host}:${p.hostPort}:${p.container}`);
  if (ports.sort().join() !== wantPorts.sort().join()) reasons.push('ports');

  const env = new Set(info.Config.Env ?? []);
  if (!Object.entries(s.env).every(([k, v]) => env.has(`${k}=${v}`))) reasons.push('environment');

  const ulimits = Object.fromEntries(
    (info.HostConfig.Ulimits ?? []).map((u) => [u.Name, `${u.Soft}:${u.Hard}`]),
  );
  if (!Object.entries(s.ulimits).every(([k, v]) => ulimits[k] === v)) reasons.push('ulimits');
  return reasons;
}

async function up() {
  for (const s of services) {
    const info = inspect(s.name);
    if (info) {
      const reasons = drift(s, info);
      if (reasons.length === 0) {
        if (info.State.Running) {
          console.log(`✓ ${s.name} already running`);
        } else {
          docker(['start', s.name]);
          console.log(`↻ started ${s.name}`);
        }
        continue;
      }
      console.log(`↻ recreating ${s.name} (data volume kept):\n    ${reasons.join('\n    ')}`);
      // a graceful stop (ClickHouse flushes, Postgres checkpoints) before removing; `rm` without
      // `-v` never touches volumes
      if (info.State.Running) docker(['stop', '-t', '60', s.name]);
      docker(['rm', s.name]);
    }
    docker(runArgs(s));
    console.log(`+ created ${s.name}`);
  }
  for (const s of services) await waitReady(s);
  console.log('\nClickHouse  http://localhost:7812  (user clicklore / clicklore)');
  console.log('Postgres    postgresql://clicklore:clicklore@localhost:7543/clicklore');
}

async function waitReady(s) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (await s.ready()) {
      console.log(`✓ ${s.name} ready`);
      return;
    }
    if (inspect(s.name)?.State.Running === false) break;
    await sleep(1000);
  }
  const logs = tryDocker(['logs', '--tail', '30', s.name]);
  console.error(`${logs.stdout}${logs.stderr}`);
  throw new Error(`${s.name} did not become ready (its last log lines are above)`);
}

function down() {
  for (const s of services) {
    if (inspect(s.name)?.State.Running) docker(['stop', '-t', '60', s.name]);
    console.log(`■ ${s.name} stopped`);
  }
}

async function reset() {
  for (const s of services) {
    tryDocker(['rm', '-f', s.name]);
    tryDocker(['volume', 'rm', s.volume.name]);
    console.log(`✗ ${s.name} removed (data deleted)`);
  }
  await up();
}

function status() {
  for (const s of services) {
    const info = inspect(s.name);
    const reasons = info ? drift(s, info) : [];
    const note = reasons.length ? `  (outdated, \`up\` recreates it: ${reasons.join('; ')})` : '';
    console.log(`${s.name.padEnd(22)} ${info ? info.State.Status : 'missing'}${note}`);
  }
}

const commands = { up, down, reset, status };
const cmd = process.argv[2] ?? 'status';
if (!(cmd in commands)) {
  console.error(`usage: infra.mjs ${Object.keys(commands).join('|')}`);
  process.exit(1);
}
await commands[cmd]();
