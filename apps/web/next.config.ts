import path from 'node:path';
import type { NextConfig } from 'next';

const API = process.env.API_URL ?? 'http://127.0.0.1:4000';

const nextConfig: NextConfig = {
  turbopack: { root: path.join(__dirname, '..', '..') },
  // The NestJS API sits behind the same origin so the session cookie stays HttpOnly and SameSite.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API}/api/:path*` }];
  },
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'same-origin' }] }];
  },
};

export default nextConfig;
