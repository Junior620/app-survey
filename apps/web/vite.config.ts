import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, here('.'), 'VITE_');
  // Demonstration data is for local review only: a production build must never carry it.
  if (command === 'build' && (mode === 'demo' || env.VITE_DEMO === '1')) {
    throw new Error('Le mode Démonstration est interdit dans un build de production.');
  }
  return {
    plugins: [react()],
    resolve: {
      alias: [
        { find: /^@appsurvey\/shared$/, replacement: here('../../packages/shared/src/index.ts') },
        { find: /^@mobile-survey\/(.*)$/, replacement: here('../mobile/src/survey/$1') },
      ],
    },
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
    build: { sourcemap: false, target: 'es2022' },
  };
});
