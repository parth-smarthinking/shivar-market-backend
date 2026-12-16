import path from 'node:path';
import type { NextConfig } from 'next';

const API = process.env.API_URL ?? 'http://127.0.0.1:4000';

// Screens live at /#markets, /#balance … as in the design. Older /markets style links still land on the right one.
const SCREENS = ['markets', 'balance', 'sign-in', 'sell', 'my-lots', 'buy', 'offers', 'gp', 'admin', 'account'];

// NEXT_PUBLIC_STANDALONE=1 builds plain files for the Android app, which has no server behind it.
const standalone = process.env.NEXT_PUBLIC_STANDALONE === '1';

const nextConfig: NextConfig = {
  devIndicators: false,
  // phones on the same Wi-Fi open the dev server by this computer's network address
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.*.*.*', '*.local'],
  turbopack: { root: path.join(__dirname, '..', '..') },
  ...(standalone ? { output: 'export' as const, distDir: '.next-standalone' } : {
    // The NestJS API sits behind the same origin so the session cookie stays HttpOnly and SameSite.
    async rewrites() {
      return [{ source: '/api/:path*', destination: `${API}/api/:path*` }];
    },
    async redirects() {
      return SCREENS.map((s) => ({ source: `/${s}`, destination: `/#${s}`, permanent: false }));
    },
    async headers() {
      return [{ source: '/:path*', headers: [{ key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'same-origin' }] }];
    },
  }),
};

export default nextConfig;
