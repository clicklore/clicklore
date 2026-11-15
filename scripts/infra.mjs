#!/usr/bin/env node
// Local infrastructure (ClickHouse + Postgres) using plain `docker run`, so no compose plugin is needed.
// Usage: node scripts/infra.mjs up|down|status|reset

import { execFileSync, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const PREFIX = 'clicklore';
const services = [
  {
    name: `${PREFIX}-clickhouse`,
    image: 'clickhouse/clickhouse-server:26.3',
    volume: `${PREFIX}-clickhouse-data:/var/lib/clickhouse`,
    ports: ['127.0.0.1:7812:8123', '127.0.0.1:7900:9000'],
    env: {
      CLICKHOUSE_DB: 'clicklore',
      CLICKHOUSE_USER: 'clicklore',
      CLICKHOUSE_PASSWORD: 'clicklore',
      CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT: '1',
    },
    extra: [
      '--ulimit',
      'nofile=262144:262144',
      // The image logs at trace level by default; keep the console log quiet.
      '-v',
      `${fileURLToPath(new URL('./clickhouse/logger.xml', import.meta.url))}:/etc/clickhouse-server/config.d/logger.xml:ro`,
    ],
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
    volume: `${PREFIX}-postgres-data:/var/lib/postgresql`,
    ports: ['127.0.0.1:7543:5432'],
    env: { POSTGRES_DB: 'clicklore', POSTGRES_USER: 'clicklore', POSTGRES_PASSWORD: 'clicklore' },
    extra: [],
    // TCP, not the unix socket: the first-run init server only listens on the socket.
    ready: async () =>
      tryDocker(['exec', `${PREFIX}-postgres`, 'pg_isready', '-h', '127.0.0.1', '-U', 'clicklore'])
        .status === 0,
  },
];

const docker = (args, opts = {}) =>
  execFileSync('docker', args, { encoding: 'utf8', ...opts }).trim();
const tryDocker = (args) => spawnSync('docker', args, { encoding: 'utf8' });

function state(name) {
  const r = tryDocker(['inspect', '-f', '{{.State.Status}}', name]);
  return r.status === 0 ? r.stdout.trim() : 'missing';
}

function image(name) {
  const r = tryDocker(['inspect', '-f', '{{.Config.Image}}', name]);
  return r.status === 0 ? r.stdout.trim() : null;
}

async function up() {
  for (const s of services) {
    const st = state(s.name);
    const current = st === 'missing' ? null : image(s.name);
    if (current && current !== s.image) {
      console.warn(
        `! ${s.name} runs ${current}, but this repo expects ${s.image}. Recreate it to upgrade ` +
          `(\`pnpm infra:reset\` deletes its data).`,
      );
    }
    if (st === 'running') {
      console.log(`✓ ${s.name} already running`);
      continue;
    }
    if (st !== 'missing') {
      docker(['start', s.name]);
      console.log(`↻ started ${s.name}`);
      continue;
    }
    const args = ['run', '-d', '--name', s.name, '--restart', 'unless-stopped', '-v', s.volume];
    // Cap Docker's json-file log so a chatty container cannot fill the disk.
    args.push('--log-opt', 'max-size=50m', '--log-opt', 'max-file=3');
    for (const p of s.ports) args.push('-p', p);
    for (const [k, v] of Object.entries(s.env)) args.push('-e', `${k}=${v}`);
    args.push(...s.extra, s.image);
    docker(args);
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
    await sleep(1000);
  }
  throw new Error(`${s.name} did not become ready within 90s`);
}

function down() {
  for (const s of services) {
    if (state(s.name) === 'running') docker(['stop', s.name]);
    console.log(`■ ${s.name} stopped`);
  }
}

async function reset() {
  for (const s of services) {
    tryDocker(['rm', '-f', s.name]);
    tryDocker(['volume', 'rm', s.volume.split(':')[0]]);
    console.log(`✗ ${s.name} removed (data deleted)`);
  }
  await up();
}

function status() {
  for (const s of services) console.log(`${s.name.padEnd(22)} ${state(s.name)}`);
}

const commands = { up, down, reset, status };
const cmd = process.argv[2] ?? 'status';
if (!(cmd in commands)) {
  console.error(`usage: infra.mjs ${Object.keys(commands).join('|')}`);
  process.exit(1);
}
await commands[cmd]();
