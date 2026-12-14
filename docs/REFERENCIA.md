# Referência do sistema

Detalhes de permissões, matrícula, financeiro, integrações e ranking.

## 1. Papéis e permissões

| | Dono | Admin | Professor | Financeiro |
|---|:-:|:-:|:-:|:-:|
| Criar dojôs, planos e equipe | ✅ | ✅ | ❌ | ❌ |
| Ver alunos do(s) seu(s) dojô(s) | ✅ | ✅ | ✅ | ✅ |
| Aceitar ou recusar matrícula | ✅ | ✅ | ✅ (do seu dojô) | ❌ |
| **Graduação e foto do aluno** | ✅ | ✅ | ✅ | ❌ |
| Ver cobranças, dar baixa em espécie, caixa | ✅ | ✅ | ⚙️ opcional (só dos dojôs dele) | ✅ |
| Gerar mensalidades e lançar despesas gerais | ✅ | ✅ | ⚙️ só se tiver financeiro + todos os dojôs | ✅ |
| WhatsApp (fila e integração) | ✅ | ✅ | ❌ | ✅ |
| Ver contratos e documentos | ✅ | ✅ | ❌ | ✅ |
| Criar competições e lançar resultados (ranking) | ✅ | ✅ | ⚙️ opcional (só atletas dos dojôs dele) | ❌ |
| Editar/excluir competições | ✅ | ✅ | ⚙️ só se puder lançar e tiver todos os dojôs | ❌ |
| Transferir ou excluir a academia | ✅ | ❌ | ❌ | ❌ |

**Dojôs:** ao convidar (ou em Configurações → Equipe → *Editar acesso*), o dono escolhe **um, vários ou todos** os dojôs. No banco, cada dojô vira uma linha em `academy_members` com `dojo_id` preenchido; "todos os dojôs" é uma linha só com `dojo_id` vazio.

**Ranking do professor (⚙️):** a caixa *Pode lançar pontos no ranking* (coluna `lanca_ranking`, ligada por padrão) decide se o professor cadastra competições e marca inscrições e medalhas. Ele só lança para atletas dos dojôs dele. Quem decide no banco é a função `lanca_ranking(academia, dojô)`.

**Financeiro do professor (⚙️):** a caixa *Acesso ao financeiro* (coluna `acesso_financeiro`) libera para o professor as cobranças, baixas em espécie e o caixa **apenas dos dojôs que ele tem**. Quem decide isso no banco é a função `acessa_financeiro(academia, dojô)`, usada nas regras de RLS de `cobrancas` e `lancamentos`.

---

## 2. Fluxo da matrícula

1. **Link público por dojô** (`#/matricula/<token>`). Os pais seguem 3 etapas:
   - **Dados:** aluno, endereço e responsável. Os CPFs são validados, a idade é calculada pelo banco, e há o aceite da LGPD.
   - **Plano e contrato:** escolhem o plano e leem o contrato, montado pelo servidor com os dados digitados.
   - **Assinatura:** assinatura desenhada na tela e selfie tirada na hora. No computador, a selfie é tirada pelo celular, via QR Code.
2. O contrato é gravado **já assinado**, com as evidências: texto exato, hash SHA-256, imagem da assinatura, selfie, data e hora, IP e navegador.
3. Em **Matrículas**, dono, admin ou o professor do dojô veem a assinatura e a selfie e clicam em **Aceitar** (matrícula e aluno ativos) ou **Recusar** (com motivo).
4. **Graduação e foto** do aluno continuam sendo campos só do ADM e do professor, na ficha do aluno.
5. Anexos extras (atestado, documento…) vão em **Contratos e documentos**, na ficha do aluno.

## 3. Cobrança e financeiro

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

```
As chaves são criptografadas no **Supabase Vault**. Nem o dono consegue lê-las de volta pelo app: só as edge functions têm acesso.

---

## 4. Ranking

Funciona como o sistema de ranking original:

| Conceito | Como funciona |
|---|---|
| **Tipos de competição** | Cada tipo tem pontos de inscrição, ouro, prata e bronze. Os padrões são Copas e Municipais (25/50/25/15), Estaduais (45/90/45/25), Nacionais (50/120/60/30) e Mundiais (75/150/75/35). Dá para editar na aba **Pontuação**. |
| **Competições** | Nome, data, local e tipo. Professores e administradores cadastram. |
| **Lançar resultados** | Escolha a competição e a modalidade. Na modalidade **Inscrição**, marque quem se inscreveu (soma os pontos de inscrição). Nas outras (Kata/Kumitê individual e equipe, Kumitê equipe com revezamento), aparecem só os inscritos, e você escolhe 1º, 2º ou 3º lugar. |
| **Categorias de idade** | Mirim A (até 5), Mirim B (6–7), Mirim C (8–9), Infantil A (10–11), Infantil B (12–13), Infanto (14–15), Juvenil (16–17), Sênior A (18–34), Sênior B (35–44) e Sênior C (45+). São calculadas pela data de nascimento da ficha de matrícula. |
| **Ranking** | Escolha **Academia inteira** (com o placar dos dojôs) ou **Por dojô** (posições contadas só dentro do dojô). Filtros por gênero, categoria, modalidade e temporada. Clicar no atleta abre o histórico dele. |
| **Ranking público** | Opcional, ligado pelo botão na tela de Ranking. Fica em `…/#/ranking/<slug-da-academia>`, mostra só o primeiro e o segundo nome e não mostra foto nem documentos. |

Os pontos são sempre recalculados a partir da tabela atual: se você mudar a pontuação de um tipo de competição, o ranking inteiro se atualiza.

## 5. Exemplos de uso no front-end (supabase-js)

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

## 6. Mapa das tabelas

| Módulo | Tabelas | Views |
|---|---|---|
| Núcleo | `academies`, `dojos`, `academy_members`, `academy_invites` | |
| Matrícula | `alunos`, `responsaveis`, `aluno_responsaveis`, `graduacoes`, `historico_graduacoes`, `planos`, `matriculas`, `modelos_contrato`, `contratos`, `documentos` | `v_alunos` |
| Financeiro | `cobrancas`, `lancamentos`, `integracoes`, `modelos_mensagem`, `mensagens_whatsapp` | `v_cobrancas`, `v_alunos_financeiro`, `v_resumo_financeiro`, `v_fluxo_caixa` |
| Ranking | `professores`, `aluno_professores`, `ranking_tipos_competicao`, `ranking_competicoes`, `ranking_resultados` | `ranking_v_atletas`, `ranking_v_pontos` · funções `ranking_geral`, `ranking_publico`, `lanca_ranking` |
| Storage | buckets `fotos-alunos`, `contratos`, `documentos` (privados) e `logos` (público) | |

## Testes do banco
`supabase/tests/teste_fluxos.sql` percorre o fluxo inteiro, do cadastro ao ranking. Ele roda num Postgres comum, com os stubs de `supabase/tests/stubs.sql` simulando o Supabase.
