import { TokenBuckets } from '../lib/token-bucket';

const WINDOW_SECONDS = 15 * 60;

/**
 * Brute-force protection for login/signup, all refilling over 15 minutes:
 * - per IP (50): one client hammering many accounts;
 * - per email + IP (10): one client guessing one account;
 * - per email across all IPs (30): a distributed guess against one account.
 * All limits must have room before any is charged, so a refused attempt costs nothing.
 */
export class LoginThrottle {
  private readonly perIp: TokenBuckets;
  private readonly perEmailIp: TokenBuckets;
  private readonly perEmail: TokenBuckets;

  constructor(
    limits: { ip: number; emailIp: number; email: number } = { ip: 50, emailIp: 10, email: 30 },
    now: () => number = Date.now,
  ) {
    this.perIp = new TokenBuckets(limits.ip, limits.ip / WINDOW_SECONDS, now);
    this.perEmailIp = new TokenBuckets(limits.emailIp, limits.emailIp / WINDOW_SECONDS, now);
    this.perEmail = new TokenBuckets(limits.email, limits.email / WINDOW_SECONDS, now);
  }

  /** Charges one attempt; returns false when any limit is exhausted. */
  attempt(email: string, ip: string): boolean {
    const checks: Array<[TokenBuckets, string]> = [
      [this.perIp, ip],
      [this.perEmailIp, `${email}|${ip}`],
      [this.perEmail, email],
    ];
    if (!checks.every(([bucket, key]) => bucket.canTake(key))) return false;
    for (const [bucket, key] of checks) bucket.take(key);
    return true;
  }

  /** A correct password proves the caller knows it; clear the account's counters. */
  succeeded(email: string, ip: string): void {
    this.perEmailIp.reset(`${email}|${ip}`);
    this.perEmail.reset(email);
  }
}
