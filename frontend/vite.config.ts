import { resolve } from 'node:path'
import { defineConfig, Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Cada build ganha um número de versão. O arquivo version.json é publicado junto,
// e o sistema compara com a versão em uso para avisar "Há uma nova versão".
const VERSAO = new Date().toISOString()
const arquivoVersao = (): Plugin => ({
  name: 'arquivo-versao',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ versao: VERSAO }) })
  },
})

export default defineConfig({
  // Caminhos relativos: funciona no GitHub Pages com qualquer nome de repositório
  base: './',
  define: { __VERSAO__: JSON.stringify(VERSAO) },
  plugins: [react(), tailwindcss(), arquivoVersao()],
  build: {
    rollupOptions: {
      // duas páginas: o sistema e a mesa da competição (placar da TV)
      input: { main: resolve(__dirname, 'index.html'), mesa: resolve(__dirname, 'mesa.html') },
      output: {
        // separa as bibliotecas do código do sistema (carregamento mais rápido)
        manualChunks: { react: ['react', 'react-dom', 'react-router-dom'], supabase: ['@supabase/supabase-js'] },
      },
    },
  },
})
