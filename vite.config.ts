import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// ARTIFACT=1 builds a self-contained DEMO preview (relative paths, in-memory routing, no service worker).
const artifact = process.env.ARTIFACT === '1';

export default defineConfig({
  base: artifact ? './' : '/',
  define: artifact ? { 'import.meta.env.VITE_ROUTER': JSON.stringify('memory') } : {},
  plugins: [
    react(),
    !artifact && VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Solar AI Expert',
        short_name: 'SolarExpert',
        description: 'Rooftop PV survey, preliminary quotation and CRM for sales teams.',
        theme_color: '#0f5132',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        // Only the app shell is cached. Customer PII is never cached by the service worker
        // (03_DATA_SECURITY: no offline PII caching without tested encryption).
        globPatterns: ['**/*.{js,css,html,svg}'],
        navigateFallbackDenylist: [/^\/__/],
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
