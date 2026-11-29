import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath}from'node:url';

const repository = process.env.GITHUB_REPOSITORY?.split('/')[1];

export default defineConfig(({mode})=>({
  plugins: [react()],
  resolve:{alias:mode==='neon'?[{find:'firebase/database',replacement:fileURLToPath(new URL('./src/lib/neon-database.ts',import.meta.url))},{find:'./identity',replacement:fileURLToPath(new URL('./src/lib/identity-neon.ts',import.meta.url))}]:[]},
  base: process.env.GITHUB_ACTIONS && repository ? `/${repository}/` : '/',
  build: {
    rollupOptions: {
      input: { app: 'index.html', recovery: 'neon-recovery.html' },
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'zustand'],
          ...(mode==='neon'?{}:{firebase: ['firebase/app', 'firebase/auth', 'firebase/database']}),
        },
      },
    },
  },
}));
