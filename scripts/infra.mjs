#!/usr/bin/env node
// Local infrastructure (ClickHouse + Postgres) using plain `docker run`, so no compose plugin is needed.
// Usage: node scripts/infra.mjs up|down|status|reset

import { execFileSync, spawnSync } from 'node:child_process';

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
    extra: ['--ulimit', 'nofile=262144:262144'],
    ready: [
      'clickhouse-client',
      '--user',
      'clicklore',
      '--password',
      'clicklore',
      '-q',
      'SELECT 1',
    ],
  },
  {
    name: `${PREFIX}-postgres`,
    image: 'postgres:18-alpine',
    volume: `${PREFIX}-postgres-data:/var/lib/postgresql`,
    ports: ['127.0.0.1:7543:5432'],
    env: { POSTGRES_DB: 'clicklore', POSTGRES_USER: 'clicklore', POSTGRES_PASSWORD: 'clicklore' },
    extra: [],
    ready: ['pg_isready', '-U', 'clicklore', '-d', 'clicklore'],
  },
];

const docker = (args, opts = {}) =>
  execFileSync('docker', args, { encoding: 'utf8', ...opts }).trim();
const tryDocker = (args) => spawnSync('docker', args, { encoding: 'utf8' });

function state(name) {
  const r = tryDocker(['inspect', '-f', '{{.State.Status}}', name]);
  return r.status === 0 ? r.stdout.trim() : 'missing';
}

function up() {
  for (const s of services) {
    const st = state(s.name);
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
    for (const p of s.ports) args.push('-p', p);
    for (const [k, v] of Object.entries(s.env)) args.push('-e', `${k}=${v}`);
    args.push(...s.extra, s.image);
    docker(args);
    console.log(`+ created ${s.name}`);
  }
  for (const s of services) waitReady(s);
  console.log('\nClickHouse  http://localhost:7812  (user clicklore / clicklore)');
  console.log('Postgres    postgresql://clicklore:clicklore@localhost:7543/clicklore');
}

function waitReady(s) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (tryDocker(['exec', s.name, ...s.ready]).status === 0) {
      console.log(`✓ ${s.name} ready`);
      return;
    }
    spawnSync('sleep', ['1']);
  }
  throw new Error(`${s.name} did not become ready within 60s`);
}

function down() {
  for (const s of services) {
    if (state(s.name) === 'running') docker(['stop', s.name]);
    console.log(`■ ${s.name} stopped`);
  }
}

function reset() {
  for (const s of services) {
    tryDocker(['rm', '-f', s.name]);
    tryDocker(['volume', 'rm', s.volume.split(':')[0]]);
    console.log(`✗ ${s.name} removed (data deleted)`);
  }
  up();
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
commands[cmd]();
