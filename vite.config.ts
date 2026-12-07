import { defineConfig } from 'vitest/config';

// Relative base so the build works under any GitHub Pages sub-path (e.g. /LastVein/).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@babylonjs')) return 'babylon';
        },
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
