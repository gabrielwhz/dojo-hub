import React from 'react'
import ReactDOM from 'react-dom/client'
// HashRouter: as rotas ficam depois do # (site/#/alunos) e funcionam no GitHub Pages sem configuração extra
import { HashRouter } from 'react-router-dom'
import App from './App'
import { ProvedorAcademia, ProvedorAuth } from './contexts/Sessao'
import { ProvedorAvisos } from './components/ui'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <ProvedorAvisos>
        <ProvedorAuth>
          <ProvedorAcademia>
            <App />
          </ProvedorAcademia>
        </ProvedorAuth>
      </ProvedorAvisos>
    </HashRouter>
  </React.StrictMode>,
)
