import { defineConfig } from 'vitest/config';

// One site, several games: the launcher at the root and each game in games/<id>/.
// The relative base keeps every page working under any GitHub Pages sub-path (e.g. /LastVein/).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000,
    rollupOptions: {
      input: {
        launcher: 'index.html', // paths are relative to the repository root, where npm runs
        'lost-vein': 'games/lost-vein/index.html',
        riverborn: 'games/riverborn/index.html',
      },
      output: {
        manualChunks(id) {
          if (id.includes('@babylonjs')) return 'babylon';
        },
      },
    },
  },
  test: {
    include: ['games/*/tests/**/*.test.ts'],
  },
});
