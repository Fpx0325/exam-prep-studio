import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
export default defineConfig({
  resolve: { alias: { '@edition': fileURLToPath(new URL('./src/editions/opensource.ts', import.meta.url)) } },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom/client'],
          dexie: ['dexie'],
          zod: ['zod'],
          fflate: ['fflate'],
        },
      },
    },
  },
})
