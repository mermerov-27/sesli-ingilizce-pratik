import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

const version = (() => {
  try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'dev'; }
})();

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(`${new Date().toISOString().slice(0, 16).replace('T', ' ')} · ${version}`) },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      
      manifest: {
        name: 'Sesli İngilizce',
        short_name: 'İngilizce',
        lang: 'tr',
        display: 'standalone',
        start_url: './',
        background_color: '#0f172a',
        theme_color: '#0f172a',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
});
