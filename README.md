# 🥋 Dojô: sistema de gestão para academias de karatê

Sistema web para **várias academias**. Cada dono cria a própria academia e, dentro dela, os **dojôs** (locais de treino), cada um com sua base de alunos.

- **Matrícula online** por link: os pais preenchem a ficha, escolhem o plano e **assinam o contrato na hora** (assinatura na tela + selfie tirada na hora; no computador, a selfie é tirada pelo celular via QR Code). A academia só **aceita ou recusa**
- **Financeiro**: mensalidades com boleto/PIX (Asaas), pagamento em espécie, caixa e situação automática (*no prazo / pendente / pago*)
- **WhatsApp automático**: boleto do mês, lembretes, atraso e confirmação de pagamento
- **Ranking** de atletas da academia inteira ou por dojô (com placar dos dojôs), por inscrição e colocação, com categorias de idade e ranking público opcional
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
│   ├── INSTALAR_TUDO.sql           ← ⭐ banco completo em um único comando
│   ├── migrations/                 ← o mesmo banco, separado por módulo (histórico)
│   ├── functions/                  ← edge functions: boletos, WhatsApp e webhook de pagamento
│   └── tests/                      ← teste automático do banco
└── docs/
    ├── GUIA-DO-SISTEMA.md          ← ⭐ comece por aqui: como tudo funciona, explicado passo a passo
    ├── INTEGRACOES.md              ← como configurar Asaas e WhatsApp para um cliente
    ├── REFERENCIA.md               ← permissões, fluxos, financeiro e ranking em detalhe
    ├── WHATSAPP-META.md            ← passo a passo do WhatsApp pela API oficial da Meta
    └── emails/                     ← modelos de e-mail (confirmar conta e redefinir senha)
```

---

## 🚀 Colocando no ar (uma vez só)

### 1. Banco de dados no Supabase (um comando só)
No painel do Supabase: **SQL Editor → New query** → cole **todo** o conteúdo de **`supabase/INSTALAR_TUDO.sql`** → **Run**.
Ao terminar, aparece *"Instalação concluída!"*. Rode só uma vez, num projeto novo.

> Esse arquivo junta as migrations de `supabase/migrations/` (01 a 18). Ele também ativa as rotinas automáticas (pg_cron e pg_net). Se o Supabase não deixar ativar alguma delas, o script só mostra um aviso e o resto funciona normalmente.

### 2. Login (Supabase → Authentication → URL Configuration)
- **Site URL**: `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`
- **Redirect URLs**: adicione o mesmo endereço com `**` no final (ex.: `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/**`)
- Para testar, você pode desligar a confirmação por e-mail em *Authentication → Sign In / Providers → Email → Confirm email*.

### 2.1 E-mails personalizados (opcional)
Os modelos estão em `docs/emails/`. No Supabase, abra **Authentication → Emails → Templates**:

| Modelo no Supabase | Assunto | Arquivo |
|---|---|---|
| **Confirm sign up** | `Confirme sua conta no Dojô 🥋` | `docs/emails/confirmar-conta.html` |
| **Reset password** | `Redefinição de senha — Dojô` | `docs/emails/redefinir-senha.html` |

Cole o HTML inteiro no campo *Message body* e salve.
> Projetos novos no plano gratuito só podem editar os modelos depois de configurar um **SMTP próprio** (*Authentication → Emails → SMTP Settings*; Resend e Brevo têm planos grátis). Sem SMTP próprio, o Supabase também só envia e-mails para os membros da sua equipe no Supabase, com limite baixo por hora. Isso serve para testar, mas não para os pais.

### 3. Publicar com o GitHub Desktop
1. Extraia o `.zip` numa pasta (ex.: `Documentos/sistema-karate`).
2. No GitHub Desktop, escolha **File → Add local repository** e selecione a pasta. Ele vai sugerir *"create a repository"*: confirme.
3. Faça o primeiro **Commit to main** e clique em **Publish repository**. Desmarque *"Keep this code private"* se o seu plano do GitHub for gratuito (o Pages gratuito exige repositório público).
4. No site do GitHub, abra o repositório e vá em **Settings → Pages → Source**: escolha **GitHub Actions**.
5. Na aba **Actions**, rode *"Publicar no GitHub Pages"* (ou faça qualquer novo commit). Em 1 a 2 minutos o site fica em
   `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.

### 4. Primeiro teste
Crie uma conta → crie a academia → cadastre um plano (Configurações → Planos) e um dojô → em **Dojôs**, copie o link de matrícula, abra, preencha, assine e tire a selfie → em **Matrículas**, clique em **Aceitar** → em **Ranking**, cadastre uma competição e lance resultados.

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
   supabase functions deploy meta-templates
   supabase functions deploy webhook-pagamento --no-verify-jwt
   supabase functions deploy integracoes-academia
   supabase functions deploy webhook-whatsapp --no-verify-jwt
   supabase functions deploy asaas-validar-saque --no-verify-jwt
   supabase functions deploy repassar-saldos
   ```
2. **Rotinas automáticas:** o `INSTALAR_TUDO.sql` já agenda as rotinas. Para as que chamam edge functions (boletos e WhatsApp), guarde a service role key no Vault uma vez, pelo SQL Editor:
   ```sql
   select vault.create_secret('SUA_SERVICE_ROLE_KEY', 'service_role_key');
   ```
   Se o script avisou que o pg_cron não foi ativado, ative-o em *Database → Extensions* e rode de novo só o arquivo `supabase/migrations/…07_agendamentos.sql`.
3. **WhatsApp por QR code e recebimentos sem chaves (recomendado):** você configura uma vez o servidor de WhatsApp (pasta `servidor-whatsapp/`) e a sua conta Asaas com subcontas, e cadastra as chaves em *Edge Functions → Secrets*. Depois cada academia só lê um QR code e preenche os dados de quem recebe, em **Configurações → Integrações**. O passo a passo completo está no **Guia de integrações da plataforma**. A tela **Plataforma** (só para admins) confere se está tudo certo.
4. **Contas próprias (opcional):** em *Configurações → Integrações → Opções avançadas*, uma academia ainda pode usar a própria conta Asaas, Z-API ou a API oficial da Meta.

O passo a passo completo para configurar um cliente está em **[docs/INTEGRACOES.md](docs/INTEGRACOES.md)**, e a explicação de cada parte do sistema em **[docs/GUIA-DO-SISTEMA.md](docs/GUIA-DO-SISTEMA.md)**. Os detalhes de cada módulo estão em **[docs/REFERENCIA.md](docs/REFERENCIA.md)**. Para o WhatsApp pela API oficial da Meta, veja **[docs/WHATSAPP-META.md](docs/WHATSAPP-META.md)**.

> ⚠️ O modelo de contrato que vem pronto é só um ponto de partida. Revise-o com um advogado antes de usar.
