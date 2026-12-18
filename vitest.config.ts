import { defineConfig } from 'vitest/config';
// Testler, uygulamanın tarayıcıda kullandığı paket sürümünü (ör. @google/genai web) yüklesin.
export default defineConfig({
  resolve: { conditions: ['browser'] },
  test: { globals: true, environment: 'jsdom', server: { deps: { inline: ['@google/genai'] } } },
});
