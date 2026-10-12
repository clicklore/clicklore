import type { NextConfig } from 'next';

/**
 * Baseline Content-Security-Policy. Scripts and styles stay unrestricted (Next injects inline
 * ones); what matters here is that rendered content (AI answers in particular) can't load images
 * from other origins, embed plugins, change the base URL or be framed.
 */
const CSP = [
  "img-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

// `/api/*`, `/v1/*` and `/sdk/*` reach the API through route handlers (src/app/{api,v1,sdk}) that
// read CLICKLORE_API_URL at runtime; rewrites here would freeze it at build time.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  agentRules: false,
  devIndicators: { position: 'bottom-right' },
  transpilePackages: ['@clicklore/protocol'],
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'Content-Security-Policy', value: CSP }] }];
  },
};

export default nextConfig;
