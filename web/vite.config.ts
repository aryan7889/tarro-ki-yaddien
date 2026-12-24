import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: { port: 5199, strictPort: true, proxy: { '/api': 'http://localhost:8000' } },
  build: { chunkSizeWarningLimit: 800 },
});
