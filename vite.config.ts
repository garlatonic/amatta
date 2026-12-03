import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src/renderer', import.meta.url)) },
  },
  build: {
    license: { fileName: 'licenses/renderer-dependencies.md' },
    rolldownOptions: {
      ...(mode === 'personal' && { input: 'personal.html' }),
      onLog(level, log, report) {
        // The Electron renderer is entirely client-side, including the Radix components.
        if (log.code === 'MODULE_LEVEL_DIRECTIVE' && log.message.includes('"use client"')) return;
        report(level, log);
      },
    },
  },
}));
