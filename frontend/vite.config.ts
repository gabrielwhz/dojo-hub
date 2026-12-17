import { resolve } from 'node:path'
import { defineConfig, Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const VERSAO = new Date().toISOString()
const arquivoVersao = (): Plugin => ({
  name: 'arquivo-versao',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ versao: VERSAO }) })
  },
})

export default defineConfig({

  base: './',
  define: { __VERSAO__: JSON.stringify(VERSAO) },
  plugins: [react(), tailwindcss(), arquivoVersao()],
  build: {
    rollupOptions: {

      input: { main: resolve(__dirname, 'index.html'), mesa: resolve(__dirname, 'mesa.html') },
      output: {

        manualChunks: { react: ['react', 'react-dom', 'react-router-dom'], supabase: ['@supabase/supabase-js'] },
      },
    },
  },
})
