import { describe, expect, it } from 'vitest';
import { countryFromHeader, parseUserAgent } from './ua';

describe('parseUserAgent', () => {
  const cases: Array<[string, string, string, string]> = [
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
      'Chrome',
      'macOS',
      'desktop',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0',
      'Edge',
      'Windows',
      'desktop',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0',
      'Firefox',
      'Linux',
      'desktop',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
      'Safari',
      'macOS',
      'desktop',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
      'Safari',
      'iOS',
      'mobile',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0 Mobile/15E148 Safari/604.1',
      'Chrome',
      'iOS',
      'mobile',
    ],
    [
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36',
      'Chrome',
      'Android',
      'mobile',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Safari/537.36',
      'Samsung Internet',
      'Android',
      'tablet',
    ],
    [
      'Mozilla/5.0 (iPad; CPU OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
      'Safari',
      'iOS',
      'tablet',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 OPR/120.0.0.0',
      'Opera',
      'Windows',
      'desktop',
    ],
    [
      'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
      'Chrome',
      'ChromeOS',
      'desktop',
    ],
    [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Other',
      'Other',
      'bot',
    ],
  ];

  it.each(cases)('%s', (ua, browser, os, device) => {
    expect(parseUserAgent(ua)).toEqual({ browser, os, device });
  });

  it('handles a missing header', () => {
    expect(parseUserAgent(undefined)).toEqual({ browser: 'Other', os: 'Other', device: 'desktop' });
  });
});

describe('parseUserAgent hardening', () => {
  it('does not flag phone brands containing "bot" as crawlers', () => {
    const cubot =
      'Mozilla/5.0 (Linux; Android 10; CUBOT X30 Build/QP1A.190711.020) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';
    expect(parseUserAgent(cubot).device).toBe('mobile');
    for (const bot of [
      'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0)',
    ]) {
      expect(parseUserAgent(bot).device).toBe('bot');
    }
  });

  it('parses hostile, very long headers in linear time', () => {
    const hostile = `Version/1${'Safari'.repeat(3000)}`; // ~18 KB, quadratic for the old `.*` pattern
    const started = performance.now();
    for (let i = 0; i < 20; i++) parseUserAgent(`${hostile}${i}`);
    expect(performance.now() - started).toBeLessThan(50);
  });

  it('memoises results', () => {
    const ua = 'Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0';
    expect(parseUserAgent(ua)).toBe(parseUserAgent(ua));
  });

  it('reports iPadOS desktop mode as macOS (documented limitation, no touch hints server-side)', () => {
    const ipadDesktop =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';
    expect(parseUserAgent(ipadDesktop)).toEqual({
      browser: 'Safari',
      os: 'macOS',
      device: 'desktop',
    });
  });
});

describe('countryFromHeader', () => {
  it('normalises Cloudflare country codes', () => {
    expect(countryFromHeader('pl')).toBe('PL');
    expect(countryFromHeader(['DE', 'FR'])).toBe('DE');
    expect(countryFromHeader('XX')).toBe('');
    expect(countryFromHeader('T1')).toBe('');
    expect(countryFromHeader('USA')).toBe('');
    expect(countryFromHeader(undefined)).toBe('');
  });
});
