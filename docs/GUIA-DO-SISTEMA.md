# Guia do sistema, para quem está começando

Este guia explica, sem pressa, **como o sistema funciona por dentro** e **para que serve cada parte**. Leia na ordem: cada seção usa o que foi explicado antes.

---

## 1. A ideia geral em uma imagem

```
   Navegador (pais, dono, professor)
              │
              ▼
┌──────────────────────────────┐        ┌───────────────────────────────────────┐
│  FRONT-END  (GitHub Pages)   │  ───►  │  SUPABASE (o "back-end")              │
│  React: as telas, botões,    │  ◄───  │  • Banco de dados (Postgres)          │
│  formulários                 │        │  • Login (Auth)                       │
│  pasta: frontend/            │        │  • Arquivos (Storage): fotos, PDFs    │
└──────────────────────────────┘        │  • Edge Functions: código no servidor │
                                        │  • Agendador (pg_cron): rotinas       │
                                        └──────────────┬────────────────────────┘
                                                       │ conversa com
                                     ┌─────────────────┼──────────────────┐
                                     ▼                 ▼                  ▼
                                     Asaas                       WhatsApp
                                  (boleto/PIX)                (Meta ou Z-API)
```

- **Front-end** é tudo o que aparece na tela. Ele **não guarda nada**: só mostra dados e manda pedidos para o Supabase.
- **Supabase** é onde ficam os dados e as regras. Ele também roda código no servidor (edge functions) e as tarefas automáticas.
- **Serviços externos** (Asaas e WhatsApp) são contratados por cada academia. O sistema só "conversa" com eles.

### Por que o front-end pode ficar público no GitHub?
Porque ele não tem segredo nenhum. A chave `anon` que está em `frontend/src/config.ts` só permite **pedir** coisas. Quem decide se o pedido é aceito é o banco, pelas regras **RLS** (veja a seção 3).

---

## 2. Multi-academia: como um sistema atende várias academias

Imagine um prédio com vários apartamentos:
- o **sistema** é o prédio;
- cada **academia** é um apartamento;
- os **dojôs** são os cômodos de um apartamento;
- a **equipe** são os moradores, cada um com uma chave diferente.

No banco, isso vira:
- toda tabela importante tem a coluna `academy_id`, que diz a qual academia aquele registro pertence;
- a tabela `academy_members` diz **quem** pertence a **qual** academia e com **qual papel**: `dono`, `admin`, `professor` ou `financeiro`;
- se o membro tiver `dojo_id` preenchido, ele só enxerga aquele dojô. Um professor com vários dojôs tem uma linha para cada dojô;
- a coluna `acesso_financeiro` diz se um **professor** também pode ver e receber as cobranças (só dos dojôs dele).

---

## 3. Segurança: o que é RLS (Row Level Security)

RLS são **regras por linha** dentro do banco. Exemplo real do arquivo `supabase/migrations/…02_matriculas.sql`:

```sql
create policy alunos_select on public.alunos for select
  using (public.acessa_dojo(academy_id, dojo_id));
```

Em português: "uma pessoa só consegue **ler** um aluno se ela tiver acesso ao dojô desse aluno".
Mesmo que alguém mexa no front-end ou chame a API direto, o banco recusa. **É por isso que o sistema é seguro mesmo com o código público.**

As funções `tem_papel(...)` e `acessa_dojo(...)` (arquivo `…01_nucleo.sql`) são usadas por todas as regras.

---

## 4. Cada tela do sistema: para que serve e o que acontece por trás

### Entrar / Início / Criar academia
- **Tela:** login por e-mail e senha. Quem ainda não tem academia cai na tela **Início**, que mostra:
  - o botão **Criar minha academia**;
  - os **convites** recebidos, com Aceitar e Recusar;
  - os **avisos do sistema**.
- **Por trás:** o Supabase Auth cria o usuário. A função `criar_academia()` cria a academia e coloca você como `dono`. A função `meus_convites()` lista os convites feitos para o seu e-mail.

### Notificações (sino 🔔 no topo)
- **Avisos do sistema** (tabela `avisos_sistema`): novidades, manutenções e dicas para **todos** os usuários. Só os **administradores da plataforma** publicam, pela própria tela de notificações (botão **Publicar aviso**).
- Para se tornar administrador da plataforma, rode uma vez no SQL Editor:
  ```sql
  insert into public.admins_plataforma (user_id)
  select id from auth.users where email = 'SEU_EMAIL@exemplo.com';
  ```
- O número vermelho no sino mostra os avisos não lidos mais os convites. Ao abrir a tela, os avisos são marcados como lidos (tabela `avisos_lidos`).

### Painel
- **Tela:** números do dia (alunos ativos, fichas para aprovar, inadimplência, aniversariantes).
- **Por trás:** a função `painel_resumo()` calcula tudo de uma vez. Ele se atualiza sozinho em tempo real (seção 6).

### Dojôs
- **Tela:** cadastro dos locais de treino e o **link de matrícula** de cada um.
- **Por trás:** cada dojô tem um `token_matricula` (um código aleatório). O link é `…/#/matricula/<token>`. Trocar o token ("Novo link") invalida o link antigo.

### Ficha de matrícula (página pública, sem login)
- **Tela:** os pais preenchem em 3 etapas: **Dados → Plano e contrato → Assinatura**.
- **Por trás:**
  1. `dojo_publico(token)` traz o nome da academia e os planos.
  2. `previa_contrato_ficha(...)` monta o contrato com os dados digitados, no servidor.
  3. `enviar_ficha_matricula(...)` grava aluno, responsável, matrícula e contrato assinado, com estas provas: imagem da assinatura, selfie, IP, navegador, data e hora, e o **hash SHA-256** do texto. O hash é uma "impressão digital" do contrato: se alguém mudar uma vírgula, ele muda.
- **Selfie:** só pode ser tirada **na hora**, não dá para enviar uma foto da galeria. No celular, a câmera abre na própria página. No **computador**, aparece um **QR Code**: a pessoa lê com o celular, abre a página `#/selfie/<código>`, tira a foto e envia. O computador pergunta ao banco a cada 2 segundos se a foto chegou (funções `criar_sessao_selfie`, `enviar_selfie_sessao` e `buscar_selfie_sessao`). Cada QR Code vale 15 minutos.
- **Importante:** quem não tem login **não acessa nenhuma tabela**, só essas funções. Elas são `security definer`, ou seja, rodam com permissão própria e validam tudo antes de gravar.

### Alunos
- **Tela:** lista com idade, faixa, responsável e situação financeira. Clique para abrir a ficha.
- **Ficha do aluno:** foto, graduações, professores, matrícula, cobranças, contratos e documentos.
- **Graduações:** o **histórico** é quem manda. A faixa atual é sempre a da graduação com a **data mais recente**.
  - **Registrar**, **editar** (faixa, data, examinador, observação) e **remover** uma graduação: o banco ajusta a faixa atual sozinho (gatilho `trg_historico_graduacoes_faixa`).
  - **Exame de faixa** (tela Alunos): registra a graduação de vários alunos de uma vez, com a próxima faixa já sugerida (função `registrar_exame_faixa`).
- **Por trás:** a view `v_alunos` junta aluno, dojô, faixa e responsável, e calcula a **idade** pela data de nascimento (a idade não é guardada, porque mudaria todo ano).

### Matrículas
- **Tela:** as fichas que chegaram, cada uma com a **selfie**, a **assinatura**, o plano e os dados. Botões **Aceitar** e **Recusar**.
- **Quem pode decidir:** dono, admin e o **professor do dojô** da ficha.
- **Por trás:**
  - `aprovar_matricula()` só aceita se houver contrato assinado. Ela deixa a matrícula e o aluno **ativos** e coloca a primeira faixa (ex.: Branca), se o aluno ainda não tiver uma.
  - `recusar_matricula()` cancela a matrícula e guarda o motivo.
- **Cadastro no balcão:** em **Alunos → Nova matrícula**, abra a ficha online e deixe o responsável preencher e assinar ali mesmo.

### Financeiro
- **Cobranças:** cada mensalidade é uma linha na tabela `cobrancas`. A **situação** é calculada na hora (view `v_cobrancas`):
  - `no_prazo` = em aberto e não venceu;
  - `pendente` = em aberto e venceu;
  - `pago`.
- **Receber em espécie:** `registrar_pagamento()` marca como paga, calcula multa e juros se estiver atrasada e lança no caixa.
- **Caixa:** tabela `lancamentos`. Os pagamentos entram sozinhos (trigger), e as despesas você lança.
- **Boleto/PIX:** a rotina diária chama a edge function `gerar-cobrancas`, que cria a cobrança no Asaas. Quando os pais pagam, o Asaas avisa o sistema pelo **webhook** (`webhook-pagamento`), e a cobrança vira "paga" sozinha.

### WhatsApp
- **Tela:** as mensagens automáticas (ligar/desligar, dias dos lembretes) e o histórico de envios.
- **Por trás:** quando algo acontece (ficha recebida, boleto emitido, pagamento…), um **trigger** coloca a mensagem na **fila** (`mensagens_whatsapp`). A cada 5 minutos, a edge function `processar-whatsapp` pega a fila e envia. Se falhar, ela tenta de novo até 3 vezes.

### Ranking
- **Pontuação:** tipos de competição e os pontos de inscrição, ouro, prata e bronze.
- **Competições** e **Lançar resultados:** primeiro os inscritos, depois as colocações por modalidade.
- **Ranking (academia inteira ou por dojô):** calculado pela função `ranking_geral()`. No modo academia aparece também o placar dos dojôs.
- **Ranking público:** link aberto que mostra só o primeiro e o segundo nome.

### Configurações
- **Academia:** dados, logo, multa, juros e dia de vencimento.
- **Planos:** os valores que aparecem na ficha.
- **Graduações:** faixas e cores.
- **Contrato:** o texto do contrato (com variáveis como `{{aluno_nome}}`), que os pais leem e assinam na ficha.
- **Equipe:** convites por link.
- **Integrações:** Asaas e WhatsApp (guia em `docs/INTEGRACOES.md`).

---

## 5. Palavras que aparecem no código

| Palavra | O que é |
|---|---|
| **Tabela** | Onde os dados ficam guardados (ex.: `alunos`). |
| **View** (`v_…`) | Uma "consulta salva" que junta tabelas e calcula campos. Não guarda dados. |
| **Função / RPC** | Código SQL que o front-end chama pelo nome: `supabase.rpc('nome', {...})`. |
| **Trigger** | Código que roda **sozinho** quando algo muda (ex.: pagamento → lançamento no caixa). |
| **Policy (RLS)** | Regra de quem pode ler ou alterar cada linha. |
| **Migration** | Arquivo SQL que cria ou altera o banco. Ficam em `supabase/migrations/`, em ordem. |
| **Edge function** | Código TypeScript que roda no servidor do Supabase (pasta `supabase/functions/`). Usado para falar com o Asaas e o WhatsApp, porque precisa de chaves secretas. |
| **Webhook** | Um endereço do nosso sistema que um serviço externo chama para avisar algo ("o boleto foi pago!"). |
| **Vault** | Cofre do Supabase onde as chaves secretas ficam criptografadas. |
| **pg_cron** | Agendador do banco (ex.: "todo dia às 9h, rode os lembretes"). |
| **Realtime** | Recurso do Supabase que avisa o navegador quando uma tabela muda. |

---

## 6. Como as páginas se atualizam

| Situação | O que acontece |
|---|---|
| Você salva ou aceita algo | A página busca os dados de novo **sem piscar**: os dados antigos ficam na tela e uma barrinha aparece no topo. |
| Outra pessoa muda algo (ficha nova, pagamento confirmado, resultado lançado) | **Tempo real:** a tela recebe o aviso do Supabase e se atualiza sozinha. |
| Você volta para a aba depois de um tempo | A página busca os dados de novo automaticamente. |
| Você publica uma versão nova no GitHub | Quem estiver com o sistema aberto vê o aviso **"Há uma nova versão — Atualizar"**. |

No código:
- `frontend/src/lib/useCarregar.ts`: busca os dados e atualiza ao voltar para a aba;
- `frontend/src/lib/aoVivo.ts`: tempo real;
- `frontend/src/components/Avisos.tsx`: barrinha de progresso e aviso de nova versão.

---

## 7. Onde mexer para mudar cada coisa

| Quero mudar… | Arquivo |
|---|---|
| URL ou chave do Supabase | `frontend/src/config.ts` |
| Cores | `frontend/src/index.css` (bloco `@theme`) |
| Uma tela | `frontend/src/pages/…` (o nome do arquivo é o nome da tela) |
| Botões, campos, tabelas (visual geral) | `frontend/src/components/ui.tsx` |
| Menu lateral | `frontend/src/components/Layout.tsx` |
| Textos de ajuda das telas | a linha `<AjudaPagina … />` de cada página |
| Regras do ranking (categorias, modalidades) | `frontend/src/lib/ranking.ts` e `supabase/migrations/…05_ranking.sql` |
| Textos dos templates da Meta | `supabase/functions/_shared/metaTemplates.ts` |
| Banco de dados | crie uma **nova** migration em `supabase/migrations/` (não edite as antigas) |

### Testar no seu computador antes de publicar
```bash
cd frontend
npm install      # só na primeira vez
npm run dev      # abre http://localhost:5173 e recarrega sozinho quando você salva um arquivo
```
Quando estiver bom: **GitHub Desktop → Commit → Push**. O GitHub publica sozinho.
