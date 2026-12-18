import { defineConfig } from 'vitest/config';
// Testler, uygulamanın tarayıcıda kullandığı paket sürümünü (ör. @google/genai web) yüklesin.
export default defineConfig({
  resolve: { conditions: ['browser'] },
  define: { __APP_VERSION__: JSON.stringify('test') },
  test: { globals: true, environment: 'jsdom', server: { deps: { inline: ['@google/genai'] } } },
});
