import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        models: resolve(import.meta.dirname, 'models.html'),
        login: resolve(import.meta.dirname, 'login.html'),
        console: resolve(import.meta.dirname, 'console/index.html'),
        admin: resolve(import.meta.dirname, 'admin/index.html'),
      },
    },
  },
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:3100', changeOrigin: true },
      '/v1': { target: 'http://127.0.0.1:3100', changeOrigin: true },
      '/v1beta': { target: 'http://127.0.0.1:3100', changeOrigin: true },
    },
  },
});
