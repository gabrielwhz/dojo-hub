import React from 'react'
import ReactDOM from 'react-dom/client'
// HashRouter: as rotas ficam depois do # (site/#/alunos) e funcionam no GitHub Pages sem configuração extra
import { HashRouter } from 'react-router-dom'
import App from './App'
import { ProvedorAcademia, ProvedorAuth } from './contexts/Sessao'
import { ProvedorAvisos, ProvedorConfirmacao } from './components/ui'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans/700.css'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <ProvedorAvisos>
       <ProvedorConfirmacao>
        <ProvedorAuth>
          <ProvedorAcademia>
            <App />
          </ProvedorAcademia>
        </ProvedorAuth>
       </ProvedorConfirmacao>
      </ProvedorAvisos>
    </HashRouter>
  </React.StrictMode>,
)
