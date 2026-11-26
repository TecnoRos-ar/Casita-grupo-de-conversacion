import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// La API responde en la raiz (/groups, /tasks...). En produccion Vercel y Netlify
// publican la funcion bajo /api; en desarrollo este proxy hace lo mismo quitando el prefijo.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET || 'http://localhost:3000',
        changeOrigin: true,
        ws: true,
        rewrite: path => path.replace(/^\/api/, '')
      }
    }
  }
});
