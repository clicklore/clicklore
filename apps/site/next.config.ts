import type { NextConfig } from 'next';

// clicklore.com is plain static files: `next build` writes them to `out/`.
const nextConfig: NextConfig = {
  output: 'export',
  reactStrictMode: true,
  poweredByHeader: false,
  agentRules: false,
  trailingSlash: false,
};

export default nextConfig;
