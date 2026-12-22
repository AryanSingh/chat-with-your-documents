import { join } from 'node:path';
import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const root = join(import.meta.dirname, '../..');

const config: NextConfig = {
  output: 'standalone',
  // npm workspaces: trace from the repo root so the standalone bundle includes hoisted packages.
  outputFileTracingRoot: root,
  turbopack: { root },
  transpilePackages: ['@app/shared'],
  poweredByHeader: false,
  devIndicators: false,
  // Stops `next dev` writing an AGENTS.md into the app; the repo keeps its own rules.
  agentRules: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        // A worker takes its policy from its own response, not from the page.
        source: '/pdfjs/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'",
          },
        ],
      },
    ];
  },
};

export default config;
