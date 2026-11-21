// Operator CLI: `node dist/cli.js <command>` (in Docker: `docker compose exec server node dist/cli.js
// <command>`; in development: `pnpm --filter @clicklore/server cli <command>`). See cli/commands.ts.
import { AuthService } from './auth/service';
import { CliError, runCli, USAGE } from './cli/commands';
import { readSecret } from './cli/secret';
import { ConfigError, loadConfig, loadDotEnv } from './config';
import { createPostgres } from './db/client';
import { InviteService } from './workspaces/invites';

const argv = process.argv.slice(2);
if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(argv.length === 0 ? 1 : 0);
}

loadDotEnv();
let pg: ReturnType<typeof createPostgres> | undefined;
try {
  // the same configuration (and production guard) as the server
  const config = loadConfig();
  pg = createPostgres(config.databaseUrl, { max: 2 });
  process.exitCode = await runCli(argv, {
    auth: new AuthService(pg.db, () => {}, config.signupMode),
    invites: new InviteService(pg.db),
    webOrigin: config.webOrigin,
    print: (line) => console.log(line),
    readSecret,
  });
} catch (error) {
  // usage and configuration problems are for the operator: the message says what to fix
  if (error instanceof CliError) console.error(`Error: ${error.message}`);
  else if (error instanceof ConfigError) console.error(`ConfigError: ${error.message}`);
  else console.error(error);
  process.exitCode = 1;
} finally {
  await pg?.close();
}
