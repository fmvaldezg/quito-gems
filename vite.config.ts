import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the build works from any folder on static hosting.
  base: './',
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
