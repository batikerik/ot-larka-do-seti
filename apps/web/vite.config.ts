import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const proxy = { '/api': `http://127.0.0.1:${process.env.API_PORT ?? 3001}` };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy },
  // `vite preview` serves the production build (e2e tests, screenshots) with the same proxy.
  preview: { port: 4173, proxy },
});
