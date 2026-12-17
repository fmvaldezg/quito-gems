import { defineConfig } from 'vitest/config';

// Separate from `npm test`: this one reads the live city server (or a local copy in .cache/).
export default defineConfig({
  test: {
    include: ['scripts/**/*.check.ts'],
    environment: 'node',
    testTimeout: 180_000,
  },
});
