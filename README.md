# Sistema para Academias de Karatê: back-end no Supabase

Back-end para várias academias no mesmo sistema. Cada dono **cria a própria academia**, e dentro do painel dela cadastra os **dojôs** (locais de treino). Cada dojô tem a sua própria base de alunos, matrículas e cobranças. O isolamento entre academias e entre dojôs é feito no próprio banco, por RLS (Row Level Security).

```
Usuário (login Supabase Auth)
  └── cria → ACADEMIA  (vira "dono")
               ├── DOJÔS (Centro, Bairro, ...)  → alunos, matrículas, cobranças por dojô
               ├── EQUIPE (dono · admin · professor · financeiro), com acesso total ou a um dojô
               ├── GRADUAÇÕES, PLANOS, MODELOS DE CONTRATO e MODELOS DE MENSAGEM
               └── INTEGRAÇÕES (Asaas, WhatsApp, ZapSign) com chaves guardadas no Vault
```

---

## 1. Instalação

### Opção A: Supabase CLI (recomendado)
```bash
npm i -g supabase
supabase login
supabase link --project-ref SEU_PROJECT_REF
supabase db push                                    # aplica supabase/migrations/*
supabase functions deploy gerar-cobrancas
supabase functions deploy processar-whatsapp
supabase functions deploy enviar-contrato
supabase functions deploy webhook-pagamento  --no-verify-jwt
supabase functions deploy webhook-zapsign    --no-verify-jwt
```

### Opção B: pelo painel
Abra o **SQL Editor** e rode os arquivos de `supabase/migrations/` **em ordem** (01 → 06).

### Antes da migration 06 (rotinas automáticas)
1. Em *Database → Extensions*, ative **pg_cron** e **pg_net**.
2. No SQL Editor:
   ```sql
   select vault.create_secret('https://SEU-PROJETO.supabase.co', 'project_url');
   select vault.create_secret('SUA_SERVICE_ROLE_KEY', 'service_role_key');
   ```

| Rotina | Quando (horário de Brasília) | O que faz |
|---|---|---|
| `gerar-mensalidades` | dia 1º, 06:00 | Cria as mensalidades do mês de todas as matrículas ativas. Pode rodar mais de uma vez sem duplicar. |
| `emitir-boletos` | diário, 06:15 | Emite boleto ou PIX no Asaas e cancela no gateway os boletos de quem pagou em espécie |
| `lembretes-cobranca` | diário, 09:00 | Régua: lembrete 3 dias antes, aviso no dia do vencimento e aviso 3 dias após |
| `enviar-whatsapp` | a cada 5 min, das 08h às 20h | Envia a fila de mensagens, com até 3 tentativas |

---

## 2. Papéis e permissões

| | Dono | Admin | Professor | Financeiro |
|---|:-:|:-:|:-:|:-:|
| Criar dojôs, planos e equipe | ✅ | ✅ | ❌ | ❌ |
| Ver alunos do(s) seu(s) dojô(s) | ✅ | ✅ | ✅ | ✅ |
| Aprovar matrícula e gerar contrato | ✅ | ✅ | ❌ | ❌ |
| **Graduação e foto do aluno** | ✅ | ✅ | ✅ | ❌ |
| Ver cobranças, dar baixa em espécie, caixa | ✅ | ✅ | ❌ | ✅ |
| Ver contratos e documentos | ✅ | ✅ | ❌ | ✅ |
| Criar competições e lançar resultados (ranking) | ✅ | ✅ | ✅ | ❌ |
| Transferir ou excluir a academia | ✅ | ❌ | ❌ | ❌ |

Um membro com `dojo_id` preenchido em `academy_members` só enxerga aquele dojô. Com `dojo_id` vazio, enxerga todos.

---

## 3. Fluxo da matrícula

1. **Link público por dojô.** Cada dojô tem um `token_matricula`. O formulário público fica em, por exemplo, `seusite.com/matricula/<token>`. Ele chama `dojo_publico(token)` para exibir o cabeçalho e `enviar_ficha_matricula(...)` para enviar a ficha. O visitante anônimo **não acessa nenhuma tabela**, só essas duas funções.
   - Dados do aluno: nome, data de nascimento, CPF, endereço (a idade é calculada pelo banco, não é digitada).
   - Dados do responsável: nome, CPF, telefone (WhatsApp) e e-mail. Se o aluno tiver 18 anos ou mais, o próprio aluno pode ser o responsável.
   - Os CPFs são validados pelos dígitos verificadores. A ficha guarda o JSON original, a data e hora do aceite, o IP e o navegador, o que serve de prova.
   - **Graduação e foto não aparecem na ficha.** Só o ADM preenche esses campos.
2. O responsável recebe no WhatsApp: *"Recebemos a ficha..."*.
3. **O ADM aprova** com `aprovar_matricula(...)`: define plano, valor, dia de vencimento, forma de cobrança e graduação. O sistema gera o contrato a partir do modelo padrão, já com os dados preenchidos.
4. **Assinatura:**
   - **ZapSign** (automático): o painel chama a edge function `enviar-contrato`. O responsável recebe o link pelo WhatsApp e assina com **selfie e foto do documento** (opcionalmente com biometria facial). O webhook salva o PDF assinado e as evidências, e a matrícula fica **ativa** automaticamente.
   - **gov.br** (manual): o gov.br não oferece integração por API para sistemas privados. Nesse caso o responsável baixa o PDF, assina em assinador.iti.br e devolve o arquivo. O ADM sobe o PDF no bucket `contratos` e chama `confirmar_assinatura_manual(...)`.
   - **Presencial**: o mesmo caminho do gov.br, com o papel digitalizado.
5. Para anexar o **contrato de pagamento** ou outros documentos, use a tabela `documentos` e o bucket `documentos`.

---

## 4. Cobrança e financeiro

**Situação automática de cada cobrança** (view `v_cobrancas`, coluna `situacao`). Ela é calculada a cada consulta, sem depender de rotina:

| Situação | Regra |
|---|---|
| `no_prazo` | em aberto e o vencimento ainda não passou |
| `pendente` | em aberto e já venceu (a coluna `dias_atraso` mostra há quantos dias) |
| `pago` | baixa pelo webhook (boleto/PIX) ou baixa manual |
| `cancelado` | cancelada pelo ADM |

- **Pagamento em espécie:** `registrar_pagamento(cobranca_id, 'dinheiro')`. O valor já entra com multa e juros, se estiver vencido. A baixa registra quem recebeu e lança uma entrada no caixa. Se havia boleto emitido, ele é cancelado no gateway na rotina seguinte. Para desfazer um lançamento errado, use `estornar_pagamento`.
- **Caixa:** a tabela `lancamentos` registra entradas e saídas (aluguel, material...). As views `v_resumo_financeiro` (previsto, recebido, em espécie, a receber, inadimplente, por dojô e por mês) e `v_fluxo_caixa` resumem os números.
- **Badge do aluno:** `v_alunos_financeiro.situacao_geral` mostra `em_dia`, `no_prazo` ou `pendente`.
- **Cobranças avulsas:** exame de faixa, taxa de matrícula e eventos usam a mesma tabela `cobrancas`, com outro `tipo`.
- Multa e juros padrão ficam em `academies` (2% e 1% ao mês). O Asaas recebe esses mesmos valores ao emitir o boleto.

**WhatsApp:** os textos ficam em `modelos_mensagem`. Cada academia edita os seus e pode desligar qualquer um. As variáveis disponíveis são `{{responsavel_nome}}`, `{{aluno_nome}}`, `{{valor}}`, `{{vencimento}}`, `{{competencia}}`, `{{link_boleto}}`, `{{linha_digitavel}}`, `{{pix}}`, `{{dias_atraso}}` e `{{link_assinatura}}`.
A mesma mensagem não sai duas vezes (coluna `chave_dedup`). Quando o pagamento entra, os lembretes pendentes são cancelados.

Provedores suportados: **Z-API**, **Evolution API** e **Meta Cloud API** (a da Meta exige templates aprovados). Para adicionar outro, edite `functions/_shared/whatsapp.ts`.

### Configurando as integrações (pelo painel do ADM)
```js
// Asaas (gateway de boleto/PIX)
await supabase.rpc('salvar_integracao', { p_academy, p_tipo: 'pagamento', p_provedor: 'asaas',
  p_config: { sandbox: true, webhook_token: 'um-token-longo-aleatorio' }, p_segredo: 'SUA_API_KEY_ASAAS' })

// WhatsApp via Z-API
await supabase.rpc('salvar_integracao', { p_academy, p_tipo: 'whatsapp', p_provedor: 'zapi',
  p_config: { instance_id: '...', client_token: '...' }, p_segredo: 'TOKEN_DA_INSTANCIA' })

// ZapSign
await supabase.rpc('salvar_integracao', { p_academy, p_tipo: 'assinatura', p_provedor: 'zapsign',
  p_config: { sandbox: true, biometria: false, webhook_token: 'outro-token' }, p_segredo: 'API_TOKEN_ZAPSIGN' })
```
As chaves são criptografadas no **Supabase Vault**. Nem o dono consegue lê-las de volta pelo app: só as edge functions têm acesso.

---

## 5. Ranking (em aberto)

O arquivo `05_ranking_provisorio.sql` fica **isolado** de propósito. Nenhuma outra parte do sistema depende dele.

- **Fixo (contrato de integração):** a view `ranking_v_atletas` entrega cada aluno da ficha de matrícula já com **idade**, idade no ano, sexo, graduação e dojô. Esse é o ponto de ligação para o seu sistema de ranking existente.
- **Esboço substituível:** `ranking_competicoes` (o professor cria a competição e define os pontos de ouro, prata e bronze e os **pontos por participação**), `ranking_resultados` (guarda a idade do atleta no dia da competição) e as views `ranking_v_pontos` e `ranking_v_classificacao`.
- Quando você recuperar o sistema antigo, apague o esboço com o bloco `DROP` no fim do arquivo e mantenha `ranking_v_atletas`.

---

## 6. Exemplos de uso no front-end (supabase-js)

```js
// Onboarding: o dono cria a academia
const { data: academyId } = await supabase.rpc('criar_academia', { p_nome: 'Academia Bushido' })

// Seletor de academias do usuário
const { data } = await supabase.rpc('minhas_academias')

// Lista de alunos com idade, graduação e responsável
const { data: alunos } = await supabase.from('v_alunos').select('*').eq('dojo_id', dojoId).order('nome')

// Painel financeiro do mês
const { data: cobr } = await supabase.from('v_cobrancas').select('*')
  .eq('academy_id', academyId).gte('vencimento', '2027-01-01').lt('vencimento', '2027-02-01')

// Baixa em espécie
await supabase.rpc('registrar_pagamento', { p_cobranca: id, p_forma: 'dinheiro' })

// Foto do aluno (campo do ADM)
await supabase.storage.from('fotos-alunos').upload(`${academyId}/${alunoId}.jpg`, arquivo, { upsert: true })
await supabase.from('alunos').update({ foto_path: `${academyId}/${alunoId}.jpg` }).eq('id', alunoId)
```

---

## 7. Mapa das tabelas

| Módulo | Tabelas | Views |
|---|---|---|
| Núcleo | `academies`, `dojos`, `academy_members`, `academy_invites` | |
| Matrícula | `alunos`, `responsaveis`, `aluno_responsaveis`, `graduacoes`, `historico_graduacoes`, `planos`, `matriculas`, `modelos_contrato`, `contratos`, `documentos` | `v_alunos` |
| Financeiro | `cobrancas`, `lancamentos`, `integracoes`, `modelos_mensagem`, `mensagens_whatsapp` | `v_cobrancas`, `v_alunos_financeiro`, `v_resumo_financeiro`, `v_fluxo_caixa` |
| Ranking | `ranking_competicoes`, `ranking_resultados` *(provisórias)* | `ranking_v_atletas` *(fixa)*, `ranking_v_pontos`, `ranking_v_classificacao` |
| Storage | buckets `fotos-alunos`, `contratos`, `documentos` (privados) e `logos` (público) | |

## 8. Testes
`tests/teste_fluxos.sql` percorre o fluxo inteiro: criação de academia, isolamento entre academias, ficha anônima, aprovação, contrato, assinatura, mensalidades, baixa em espécie, webhook, permissões do professor, fila de WhatsApp, ranking, Storage e Vault. Ele roda num Postgres comum, com os stubs de `tests/stubs.sql` simulando o Supabase.

> ⚠️ O modelo de contrato gerado é só um ponto de partida. Revise-o com um advogado antes de usar.
