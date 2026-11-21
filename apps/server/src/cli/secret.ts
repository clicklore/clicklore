import { stderr, stdin } from 'node:process';
import { CliError } from './commands';

/**
 * Reads a secret from standard input: a hidden prompt (no echo) on a terminal, otherwise all of
 * the piped input with one trailing newline removed.
 */
export function readSecret(prompt: string): Promise<string> {
  return stdin.isTTY ? promptHidden(prompt) : readPiped();
}

async function readPiped(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(chunk as Buffer);
  return stripNewline(Buffer.concat(chunks).toString('utf8'));
}

/** Removes one trailing `\n` or `\r\n` (what `echo` or a heredoc adds), nothing else. */
export function stripNewline(value: string): string {
  return value.replace(/\r?\n$/, '');
}

function promptHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    stderr.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const done = (error?: Error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stderr.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done();
        if (ch === '\u0003') return done(new CliError('Cancelled'));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
  });
}
