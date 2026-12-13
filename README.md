# 🥋 Dojô: sistema de gestão para academias de karatê

Sistema web para **várias academias**. Cada dono cria a própria academia e, dentro dela, os **dojôs** (locais de treino), cada um com sua base de alunos.

- **Matrícula online** por link (ficha para os pais), aprovação pelo ADM e **contrato com assinatura digital** (ZapSign com selfie e documento, ou gov.br manual)
- **Financeiro**: mensalidades com boleto/PIX (Asaas), pagamento em espécie, caixa e situação automática (*no prazo / pendente / pago*)
- **WhatsApp automático**: boleto do mês, lembretes, atraso e confirmação de pagamento
- **Ranking** de atletas e de professores, por inscrição e colocação, com categorias de idade e ranking público opcional
- Front-end em **React** publicado no **GitHub Pages**. Banco, login, arquivos e rotinas no **Supabase**

---

## 📁 Estrutura

```
├── .github/workflows/
│   └── publicar-github-pages.yml   ← publica o site sozinho a cada push na main
├── frontend/                       ← telas (React + Vite + TypeScript + Tailwind)
│   └── src/
│       ├── config.ts               ← ⭐ URL e chave anon do Supabase
│       ├── pages/                  ← Painel, Alunos, Matrículas, Financeiro, WhatsApp, Dojôs, Configurações
│       ├── pages/ranking/          ← Ranking geral, Professores, Competições, Lançar resultados, Pontuação
│       └── pages/publico/          ← páginas sem login: ficha de matrícula, ranking público, convite
├── supabase/
│   ├── migrations/                 ← banco de dados (rodar em ordem: 01 → 06; o 07 depois)
│   ├── functions/                  ← edge functions: boletos, WhatsApp, ZapSign, webhooks
│   └── tests/                      ← teste automático do banco
└── docs/REFERENCIA.md              ← permissões, fluxos, financeiro, integrações e ranking em detalhe
```

---

## 🚀 Colocando no ar (uma vez só)

### 1. Banco de dados no Supabase
No painel do Supabase, abra o **SQL Editor** e rode, **um por vez e nesta ordem**, o conteúdo de cada arquivo de `supabase/migrations/`:

| Ordem | Arquivo | O que cria |
|---|---|---|
| 1 | `…01_nucleo.sql` | academias, dojôs, equipe e permissões |
| 2 | `…02_matriculas.sql` | alunos, responsáveis, matrículas, contratos e ficha online |
| 3 | `…03_financeiro.sql` | cobranças, caixa e fila de WhatsApp |
| 4 | `…04_storage.sql` | pastas de fotos, contratos e documentos |
| 5 | `…05_ranking.sql` | ranking de atletas e professores |
| 6 | `…06_apoio_frontend.sql` | funções usadas pelas telas |
| 7 | `…07_agendamentos.sql` | **deixe para depois**: rotinas automáticas (veja "Automação" abaixo) |

> O arquivo 07 precisa das extensões *pg_cron* e *pg_net* ativadas. Sem ele o sistema funciona: só não gera mensalidades e lembretes sozinho.

### 2. Login (Supabase → Authentication → URL Configuration)
- **Site URL**: `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`
- **Redirect URLs**: adicione o mesmo endereço com `**` no final (ex.: `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/**`)
- Para testar, você pode desligar a confirmação por e-mail em *Authentication → Sign In / Providers → Email → Confirm email*.

### 3. Publicar com o GitHub Desktop
1. Extraia o `.zip` numa pasta (ex.: `Documentos/sistema-karate`).
2. No GitHub Desktop, escolha **File → Add local repository** e selecione a pasta. Ele vai sugerir *"create a repository"*: confirme.
3. Faça o primeiro **Commit to main** e clique em **Publish repository**. Desmarque *"Keep this code private"* se o seu plano do GitHub for gratuito (o Pages gratuito exige repositório público).
4. No site do GitHub, abra o repositório e vá em **Settings → Pages → Source**: escolha **GitHub Actions**.
5. Na aba **Actions**, rode *"Publicar no GitHub Pages"* (ou faça qualquer novo commit). Em 1 a 2 minutos o site fica em
   `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.

### 4. Primeiro teste
Crie uma conta → crie a academia → cadastre um dojô → em **Dojôs**, copie o link de matrícula, abra e preencha uma ficha → em **Matrículas**, aprove → em **Ranking**, cadastre uma competição e lance resultados.

---

## 🔄 Fazendo atualizações

1. Edite os arquivos (ex.: no VS Code).
2. No GitHub Desktop: escreva um resumo → **Commit to main** → **Push origin**.
3. O GitHub publica a nova versão sozinho (acompanhe na aba **Actions**).

Mudança no banco de dados? Crie um arquivo novo em `supabase/migrations/` (ex.: `20270110000001_minha_mudanca.sql`) e rode no SQL Editor. Não edite os arquivos já rodados.

### Rodar no seu computador (opcional)
Requer o [Node.js](https://nodejs.org) 20 ou mais recente.
```bash
cd frontend
npm install
npm run dev       # abre em http://localhost:5173
```
Para testar o login localmente, adicione `http://localhost:5173/**` nas *Redirect URLs* do Supabase.

---

## 🔑 Configuração do Supabase no front-end

Fica em **`frontend/src/config.ts`** (URL do projeto e chave **anon**). A chave anon é pública por natureza e pode ficar no GitHub: a proteção dos dados é feita pelas regras do banco (RLS).
⚠️ **Nunca** coloque a chave `service_role` no front-end nem no GitHub.

---

## ⚙️ Automação e integrações (quando for usar boletos e WhatsApp)

1. **Edge functions:** instale a [Supabase CLI](https://supabase.com/docs/guides/cli) e, na pasta do projeto:
   ```bash
   supabase login
   supabase link --project-ref tjitjmimepbveuypklxi
   supabase functions deploy gerar-cobrancas
   supabase functions deploy processar-whatsapp
   supabase functions deploy enviar-contrato
   supabase functions deploy webhook-pagamento --no-verify-jwt
   supabase functions deploy webhook-zapsign   --no-verify-jwt
   ```
2. **Rotinas automáticas:** em *Database → Extensions*, ative **pg_cron** e **pg_net**. No SQL Editor, rode:
   ```sql
   select vault.create_secret('https://tjitjmimepbveuypklxi.supabase.co', 'project_url');
   select vault.create_secret('SUA_SERVICE_ROLE_KEY', 'service_role_key');
   ```
   Depois rode o arquivo `…07_agendamentos.sql`.
3. **Chaves do Asaas, WhatsApp (Z-API/Evolution) e ZapSign:** cadastre no próprio sistema, em **Configurações → Integrações**. Elas ficam criptografadas no Vault, e a tela mostra as URLs de webhook prontas para copiar.

Os detalhes de cada módulo estão em **[docs/REFERENCIA.md](docs/REFERENCIA.md)**.

> ⚠️ O modelo de contrato que vem pronto é só um ponto de partida. Revise-o com um advogado antes de usar.
