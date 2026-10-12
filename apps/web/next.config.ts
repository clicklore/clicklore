import type { NextConfig } from 'next';

const apiUrl = process.env.CLICKLORE_API_URL ?? 'http://localhost:7001';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  agentRules: false,
  devIndicators: { position: 'bottom-right' },
  transpilePackages: ['@clicklore/protocol'],
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${apiUrl}/api/:path*` },
      { source: '/v1/:path*', destination: `${apiUrl}/v1/:path*` },
      { source: '/sdk/:path*', destination: `${apiUrl}/sdk/:path*` },
    ];
  },
};

export default nextConfig;
