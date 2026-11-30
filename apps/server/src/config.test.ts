import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config';

// A complete production environment (production mode also skips the local key file lookup).
const base = {
  NODE_ENV: 'production',
  CLICKHOUSE_PASSWORD: 'a3f1c9e07b5d4e2f',
  DATABASE_URL: 'postgresql://clicklore:9d2e7a4c1b8f6e30@postgres:5432/clicklore',
  WEB_ORIGIN: 'https://clicklore.example.com',
};

function refusal(env: Record<string, string | undefined>): string {
  try {
    loadConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as Error).message;
  }
  throw new Error('expected loadConfig to refuse');
}

describe('loadConfig', () => {
  it('runs background jobs unless BACKGROUND_JOBS turns them off', () => {
    expect(loadConfig(base).backgroundJobs).toBe(true);
    expect(loadConfig({ ...base, BACKGROUND_JOBS: 'false' }).backgroundJobs).toBe(false);
    expect(loadConfig({ ...base, BACKGROUND_JOBS: '1' }).backgroundJobs).toBe(true);
    expect(() => loadConfig({ ...base, BACKGROUND_JOBS: 'sometimes' })).toThrow(ConfigError);
  });

  it('ignores CF-IPCountry unless TRUST_CF_COUNTRY turns it on', () => {
    expect(loadConfig(base).trustCfCountry).toBe(false);
    expect(loadConfig({ ...base, TRUST_CF_COUNTRY: '' }).trustCfCountry).toBe(false);
    expect(loadConfig({ ...base, TRUST_CF_COUNTRY: 'false' }).trustCfCountry).toBe(false);
    expect(loadConfig({ ...base, TRUST_CF_COUNTRY: '0' }).trustCfCountry).toBe(false);
    expect(loadConfig({ ...base, TRUST_CF_COUNTRY: 'true' }).trustCfCountry).toBe(true);
    expect(loadConfig({ ...base, TRUST_CF_COUNTRY: '1' }).trustCfCountry).toBe(true);
    // on its own it does not make the server trust a proxy
    expect(loadConfig({ ...base, TRUST_CF_COUNTRY: 'true' }).trustProxy).toBe(false);
    expect(() => loadConfig({ ...base, TRUST_CF_COUNTRY: 'yes' })).toThrow(ConfigError);
  });

  it('keeps the development defaults outside production', () => {
    // an explicit key keeps the dev key-file lookup out of the test
    const config = loadConfig({ FIREWORKS_API_KEY: 'test-key' });
    expect(config.production).toBe(false);
    expect(config.cookieSecure).toBe(false);
    expect(config.webOrigin).toBe('http://localhost:7002');
    expect(config.clickhouse.password).toBe('clicklore');
    expect(config.signupMode).toBe('open');
    expect(config.trustCfCountry).toBe(false);
    expect(config.warnings).toEqual([]);
  });
});

describe('loadConfig in production', () => {
  it('accepts real credentials and a public origin, with Secure cookies and first-user signup', () => {
    const config = loadConfig(base);
    expect(config.production).toBe(true);
    expect(config.cookieSecure).toBe(true);
    expect(config.signupMode).toBe('first-user');
    expect(config.warnings).toEqual([]);
  });

  it('refuses to start without database passwords and WEB_ORIGIN, naming each variable', () => {
    const message = refusal({ NODE_ENV: 'production' });
    expect(message).toContain('CLICKHOUSE_PASSWORD is not set');
    expect(message).toContain('DATABASE_URL is not set');
    expect(message).toContain('WEB_ORIGIN is not set');
  });

  it('refuses the built-in and placeholder passwords', () => {
    expect(refusal({ ...base, CLICKHOUSE_PASSWORD: 'clicklore' })).toContain('CLICKHOUSE_PASSWORD');
    expect(refusal({ ...base, CLICKHOUSE_PASSWORD: 'change-me' })).toContain('CLICKHOUSE_PASSWORD');
    expect(
      refusal({
        ...base,
        DATABASE_URL: 'postgresql://clicklore:clicklore@localhost:7543/clicklore',
      }),
    ).toContain('DATABASE_URL');
    expect(
      refusal({ ...base, DATABASE_URL: 'postgresql://clicklore:CHANGE_ME@postgres/clicklore' }),
    ).toContain('DATABASE_URL');
  });

  it('refuses a DATABASE_URL password with malformed percent-encoding, without echoing it', () => {
    for (const password of ['s3cret%zz', '100%', 'a%E0%A4b']) {
      const message = refusal({
        ...base,
        DATABASE_URL: `postgresql://clicklore:${password}@postgres:5432/clicklore`,
      });
      expect(message).toContain('DATABASE_URL has a password with malformed percent-encoding');
      expect(message).not.toContain(password);
    }
    // well-formed escapes still decode
    const encoded = 'postgresql://clicklore:p%40ss%25word9d2e7a4c@postgres:5432/clicklore';
    expect(loadConfig({ ...base, DATABASE_URL: encoded }).databaseUrl).toBe(encoded);
    expect(
      refusal({ ...base, DATABASE_URL: 'postgresql://clicklore:%63licklore@postgres/clicklore' }),
    ).toContain('built-in default');
  });

  it('refuses a localhost WEB_ORIGIN', () => {
    expect(refusal({ ...base, WEB_ORIGIN: 'http://localhost:7002' })).toContain('WEB_ORIGIN');
    expect(refusal({ ...base, WEB_ORIGIN: 'https://127.0.0.1' })).toContain('WEB_ORIGIN');
  });

  it('refuses plain http with Secure cookies, and allows an explicit, logged opt-out', () => {
    const lan = { ...base, WEB_ORIGIN: 'http://192.168.1.20:8080' };
    expect(refusal(lan)).toContain('COOKIE_SECURE=false');
    const config = loadConfig({ ...lan, COOKIE_SECURE: 'false' });
    expect(config.cookieSecure).toBe(false);
    expect(config.warnings).toEqual([expect.stringContaining('COOKIE_SECURE=false')]);
  });

  it('never echoes the password in its errors', () => {
    const message = refusal({
      ...base,
      DATABASE_URL: 'postgresql://clicklore:changeme-s3cret@postgres/clicklore',
    });
    expect(message).not.toContain('s3cret');
  });
});

describe('signup and limits', () => {
  it('parses SIGNUP_MODE and rejects unknown modes', () => {
    expect(loadConfig({ ...base, SIGNUP_MODE: 'open' }).signupMode).toBe('open');
    expect(loadConfig({ ...base, SIGNUP_MODE: 'closed' }).signupMode).toBe('closed');
    expect(() => loadConfig({ ...base, SIGNUP_MODE: 'invite-only' })).toThrow(ConfigError);
  });

  it('has instance, workspace and project AI budgets plus a project limit', () => {
    const config = loadConfig({
      ...base,
      AI_INSTANCE_DAILY_TOKEN_LIMIT: '3000000',
      AI_WORKSPACE_DAILY_TOKEN_LIMIT: '2000000',
      MAX_PROJECTS_PER_WORKSPACE: '3',
    });
    expect(config.ai.instanceDailyTokenLimit).toBe(3_000_000);
    expect(config.ai.workspaceDailyTokenLimit).toBe(2_000_000);
    expect(config.ai.dailyTokenLimit).toBe(2_000_000);
    expect(config.maxProjectsPerWorkspace).toBe(3);
    expect(() => loadConfig({ ...base, MAX_PROJECTS_PER_WORKSPACE: '0' })).toThrow(ConfigError);
  });
});
