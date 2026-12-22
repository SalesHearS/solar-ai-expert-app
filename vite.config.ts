import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// ARTIFACT=1 builds a self-contained DEMO preview (relative paths, in-memory routing, no service worker).
const artifact = process.env.ARTIFACT === '1';
// PAGES=1 builds the DEMO for GitHub Pages: served under /<repo>/, hash routing so deep links survive reloads.
const pages = process.env.PAGES === '1';
const pagesBase = `/${process.env.PAGES_REPO ?? 'solar-ai-expert-app'}/`;

export default defineConfig({
  base: artifact ? './' : pages ? pagesBase : '/',
  define: artifact ? { 'import.meta.env.VITE_ROUTER': JSON.stringify('memory') } : pages ? { 'import.meta.env.VITE_ROUTER': JSON.stringify('hash') } : {},
  plugins: [
    react(),
    !artifact && VitePWA({
      // autoUpdate: a new release replaces the old app on the next load (there is no in-app update prompt).
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Solar AI Expert',
        short_name: 'SolarExpert',
        description: 'Rooftop PV survey, preliminary quotation and CRM for sales teams.',
        theme_color: '#d70000',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: pages ? pagesBase : '/',
        scope: pages ? pagesBase : '/',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        // Only the app shell is cached. Customer PII is never cached by the service worker
        // (03_DATA_SECURITY: no offline PII caching without tested encryption).
        globPatterns: ['**/*.{js,css,html,svg}'],
        navigateFallbackDenylist: [/^\/__/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [],
      },
    }),
  ],
  build: { chunkSizeWarningLimit: 1300 },
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: { name: 'unit', environment: 'node', include: ['tests/unit/**/*.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          environment: 'jsdom',
          include: ['tests/integration/**/*.test.{ts,tsx}'],
          setupFiles: ['tests/integration/setup.ts'],
        },
      },
    ],
    coverage: { provider: 'v8', include: ['src/engine/**', 'src/domain/**'] },
  },
});
