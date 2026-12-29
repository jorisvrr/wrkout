import type { NextConfig } from 'next'
import { networkInterfaces } from 'node:os'

// Next blocks its dev scripts for unknown hostnames; allow this machine's own LAN addresses so an iPhone can open the app.
const lan = Object.values(networkInterfaces()).flat().flatMap((n) => (n && n.family === 'IPv4' && !n.internal ? [n.address] : []))

const config: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  outputFileTracingRoot: import.meta.dirname,
  outputFileTracingIncludes: { '/api/**': ['./drizzle/**/*'] },
  serverExternalPackages: ['@electric-sql/pglite', 'postgres'],
  allowedDevOrigins: [...lan, '*.local'],
  devIndicators: false,
  // Google puts its one-time code in this address, so the development log leaves it out.
  logging: { incomingRequests: { ignore: [/\/api\/v1\/health\/callback/] } },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self' https://accounts.google.com" },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ]
  },
}
export default config
