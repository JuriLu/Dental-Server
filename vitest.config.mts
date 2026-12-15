import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['src/test-support/download-mongo-binary.ts'],
    // The first run downloads the binary (about 900 MB on Windows).
    hookTimeout: 300_000,
  },
});
