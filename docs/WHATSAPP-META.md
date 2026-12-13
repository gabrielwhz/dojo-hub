# WhatsApp pela API oficial da Meta

O sistema envia as mensagens automáticas (ficha recebida, contrato, boleto, lembretes, atraso e pagamento) pela **WhatsApp Cloud API** da Meta, usando **templates aprovados**. A Meta exige templates para qualquer conversa iniciada pela empresa.

## 1. Criar o app na Meta
1. Entre em **developers.facebook.com** → **Meus apps → Criar app**. Escolha o caso de uso **WhatsApp** (ou o tipo "Empresa") e vincule ao seu **Portfólio empresarial** (Business Manager). Se não tiver um, crie durante o processo.
2. No app, abra **WhatsApp → Configuração da API** (*API Setup*).
3. **Número:** a Meta oferece um número de teste. Para usar o número da academia, clique em **Adicionar número de telefone** e confirme por SMS ou ligação.
   ⚠️ O número não pode estar em uso no aplicativo WhatsApp (nem no WhatsApp Business) ao mesmo tempo. Use um número novo, ou apague a conta do app nesse número antes.
4. Na mesma tela, anote:
   - **Identificação do número de telefone** (*Phone number ID*)
   - **Identificação da conta do WhatsApp Business** (*WhatsApp Business Account ID* ou WABA ID)

## 2. Gerar um token permanente
O token que aparece na tela de teste expira em 24 horas. Para produção:
1. Abra **business.facebook.com → Configurações → Usuários → Usuários do sistema → Adicionar** (função Administrador).
2. Em **Atribuir ativos**, dê ao usuário acesso ao **app** e à **conta do WhatsApp** (controle total).
3. Clique em **Gerar token**, escolha o app, deixe a validade como **Nunca** e marque as permissões `whatsapp_business_messaging` e `whatsapp_business_management`.
4. Copie o token (começa com `EAA…`). Ele só aparece uma vez.

## 3. Pagamento
Em **WhatsApp Manager → Visão geral / Faturamento**, adicione uma forma de pagamento. A Meta cobra por mensagem de template entregue, com preço por país e categoria. Os templates do sistema são da categoria **Utilidade**. Consulte a tabela atual em *developers.facebook.com → WhatsApp → Pricing*.

## 4. Conectar no sistema
1. Abra **Configurações → Integrações → WhatsApp**, escolha **Meta (API oficial)** e preencha:
   - Phone number ID
   - WABA ID
   - Token: o token permanente
2. Clique em **Salvar**.
3. Abra **WhatsApp**:
   - **Enviar teste**: digite o seu número com DDI e DDD (ex.: `5519999990000`). Chega um "Hello World" da Meta. No número de teste da Meta, antes cadastre o seu número como destinatário em *API Setup → To*.
   - **Criar templates na Meta**: envia os 7 templates para aprovação.
   - **Verificar status**: mostra quais já foram aprovados. A aprovação costuma levar de minutos a algumas horas.

## 5. Publicar as funções (uma vez)
Na pasta do projeto (precisa do Node.js):
```bash
npx supabase login
npx supabase link --project-ref tjitjmimepbveuypklxi
npx supabase functions deploy meta-templates
npx supabase functions deploy processar-whatsapp
```
E no SQL Editor do Supabase (com a chave de *Project Settings → API Keys → service_role*):
```sql
select vault.create_secret('SUA_SERVICE_ROLE_KEY', 'service_role_key');
```
A partir daí, a fila é enviada a cada 5 minutos, das 8h às 20h.

## Templates do sistema
| Template | Quando é enviado | Variáveis |
|---|---|---|
| `dojo_matricula_recebida` | os pais enviam a ficha online | responsável, aluno, academia |
| `dojo_contrato_assinatura` | o contrato vai para o ZapSign | responsável, aluno, academia, link de assinatura |
| `dojo_mensalidade_disponivel` | o boleto/PIX do mês é emitido | responsável, aluno, mês, valor, vencimento, link |
| `dojo_lembrete_vencimento` | 3 dias antes do vencimento | responsável, aluno, valor, vencimento, link |
| `dojo_vence_hoje` | no dia do vencimento | responsável, aluno, valor, link |
| `dojo_mensalidade_atraso` | 3 dias após o vencimento | responsável, aluno, mês, vencimento, link |
| `dojo_pagamento_confirmado` | o pagamento é baixado | responsável, aluno, mês |

Os textos estão em `supabase/functions/_shared/metaTemplates.ts`. Para mudar um texto, crie um template novo na Meta (com outro nome) e troque o nome dele em **WhatsApp → Editar**. Um template já aprovado não pode ser editado livremente.

## Erros comuns (aparecem em WhatsApp → Histórico)
| Mensagem | Causa |
|---|---|
| `Template name does not exist in the translation` | o template ainda não foi aprovado, ou o nome/idioma está diferente |
| `Recipient phone number not in allowed list` | você está no número de teste da Meta e o destinatário não foi cadastrado |
| `Invalid OAuth access token` | token expirado (use o token permanente do usuário do sistema) |
| `Number of parameters does not match` | as variáveis do modelo no sistema não batem com o template da Meta |
