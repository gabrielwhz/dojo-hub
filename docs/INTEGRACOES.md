# Como configurar as integrações para um cliente (academia)

Este guia é para você, que vai implantar o sistema para academias clientes.

## Primeiro: o que é feito UMA vez e o que é feito POR CLIENTE

| Quando | O quê | Quem faz |
|---|---|---|
| **Uma vez** (para todo o sistema) | Publicar as edge functions e guardar a `service_role_key` no Vault (passo 0 abaixo) | Você |
| **Por cliente** | Criar as contas da academia no Asaas, no WhatsApp e no ZapSign, e colar as chaves em **Configurações → Integrações** | Você, junto com o cliente |

Cada academia usa as **próprias contas**: o dinheiro dos boletos cai na conta Asaas **dela**, e as mensagens saem do WhatsApp **dela**. O sistema guarda as chaves de cada academia separadas e criptografadas.

### Como você entra na academia do cliente
1. O cliente cria a conta dele no sistema e a academia. Ele vira o **dono**.
2. Em **Configurações → Equipe → Convidar**, ele convida o seu e-mail como **Administrador** e manda o link para você.
3. Você abre o link e aceita. Pronto: a academia dele aparece no seletor do menu lateral, e você consegue configurar as integrações.

---

## Passo 0: uma vez só, para o sistema todo

Você precisa do **Node.js** instalado. Abra o terminal na pasta do projeto (GitHub Desktop → *Repository → Open in Command Prompt*):

```bash
npx supabase login
npx supabase link --project-ref tjitjmimepbveuypklxi
npx supabase functions deploy gerar-cobrancas
npx supabase functions deploy processar-whatsapp
npx supabase functions deploy meta-templates
npx supabase functions deploy enviar-contrato
npx supabase functions deploy webhook-pagamento --no-verify-jwt
npx supabase functions deploy webhook-zapsign   --no-verify-jwt
```

Depois, no **SQL Editor** do Supabase, guarde a chave de servidor. Ela fica em *Project Settings → API Keys → service_role*:

```sql
select vault.create_secret('COLE_A_SERVICE_ROLE_KEY_AQUI', 'service_role_key');
```

> **Por que isso?** As rotinas automáticas (gerar boletos, mandar WhatsApp) rodam no servidor e precisam dessa chave para chamar as edge functions. Ela dá acesso total ao banco, então **nunca** coloque essa chave no front-end nem no GitHub.

---

## 1. Boleto e PIX: Asaas

**Para que serve:** gera os boletos e PIX das mensalidades, e avisa o sistema quando os pais pagam. Aí a cobrança vira "Pago" sozinha.

1. **Conta:** crie a conta da academia em **asaas.com**, com o CNPJ ou CPF dela.
   - Para testar sem dinheiro de verdade, crie também uma conta em **sandbox.asaas.com** e deixe **"Modo de testes (sandbox)"** marcado no sistema.
2. **Chave de API:** no Asaas, abra **Integrações → Chave de API → Gerar**. Copie a chave (começa com `$aact_`) e cole no campo **"Chave de API do Asaas"**.
3. Clique em **Salvar**. O cartão passa a mostrar **"Conectado"**.
4. **Webhook (aviso de pagamento):** no Asaas, abra **Integrações → Webhooks → Adicionar** e preencha:
   - **URL:** copie do sistema (campo "URL", botão de copiar)
   - **Token de autenticação:** copie do sistema
   - **Eventos:** `PAYMENT_RECEIVED`, `PAYMENT_CONFIRMED`, `PAYMENT_DELETED`, `PAYMENT_REFUNDED`
   - Salve e deixe o webhook **ativo**.
5. **Teste:** em **Financeiro → Avulsa**, crie uma cobrança de R$ 5,00 via PIX. Na manhã seguinte (ou rodando a função `gerar-cobrancas`), o boleto/PIX aparece no menu "⋯". No sandbox, use o botão do Asaas para simular o pagamento: a cobrança deve virar **Pago**.

> **O que é o token do webhook?** É uma senha combinada entre o Asaas e o sistema. Quando o Asaas avisa "pagou", ele manda esse token, e o sistema só aceita avisos que chegam com o token certo. Isso impede que alguém finja um pagamento.

> **Quando sair do teste:** gere a chave na conta real (asaas.com), desmarque "Modo de testes", cole a chave nova e salve. Cadastre o webhook também na conta real.

---

## 2. WhatsApp

**Para que serve:** envia sozinho a ficha recebida, o boleto do mês, os lembretes, o aviso de atraso e a confirmação de pagamento.

Escolha **um** provedor:

| | **Meta (API oficial)** | **Z-API** |
|---|---|---|
| Custo | paga por mensagem para a Meta | mensalidade fixa por número |
| Risco de bloqueio do número | baixo (oficial) | maior (não oficial) |
| Configuração | mais passos + aprovação de templates | rápida (QR Code) |
| Texto das mensagens | templates aprovados pela Meta | livre (editável no sistema) |

### 2A. Meta (API oficial)
1. Em **developers.facebook.com → Meus apps → Criar app**, adicione o produto **WhatsApp** e vincule ao Business Manager da academia.
2. Em **WhatsApp → Configuração da API**, adicione o **número da academia**. Ele não pode estar em uso no aplicativo WhatsApp: use um número novo ou apague a conta do app nesse número.
3. Copie o **Phone number ID** e o **WABA ID** para os campos do sistema.
4. Gere o **token permanente**: **business.facebook.com → Configurações → Usuários do sistema → Adicionar** (Admin), atribua o app e a conta do WhatsApp, e clique em **Gerar token**:
   - validade: **Nunca**
   - permissões: `whatsapp_business_messaging` e `whatsapp_business_management`
   - cole o token (`EAA…`) no campo **Token**.
5. Na Meta, cadastre uma **forma de pagamento** (WhatsApp Manager → Faturamento).
6. Clique em **Salvar** no sistema. Depois vá em **WhatsApp**:
   - **Enviar teste:** coloque o seu número (ex.: `5519999990000`). Deve chegar um "Hello World".
   - **Criar templates na Meta:** envia os 7 templates para aprovação.
   - **Verificar status:** aguarde todos ficarem **Aprovado**.

Mais detalhes e erros comuns: `docs/WHATSAPP-META.md`.

### 2B. Z-API
1. Crie uma instância em **z-api.io** e, no celular da academia, leia o **QR Code** (WhatsApp → Aparelhos conectados).
2. No sistema, escolha o provedor **Z-API** e preencha:
   - **ID da instância** e **Token da instância**: ficam no painel da instância
   - **Client-Token**: gerado na aba **Segurança** da conta Z-API
3. Clique em **Salvar** e, no Z-API, clique em **Ativar** o Client-Token.

**Teste (qualquer provedor):** abra o link de matrícula, envie uma ficha com o **seu** número e, em até 5 minutos, confira em **WhatsApp → Histórico de envios**.

---

## 3. Assinatura: ZapSign (opcional)

Com a **assinatura na ficha** ligada (padrão, em **Configurações → Contrato**), os pais já assinam dentro do sistema, com assinatura desenhada e selfie, **sem custo**. O ZapSign só é necessário se a academia preferir mandar o contrato depois, por link, com a validação do ZapSign.

1. Crie a conta em **zapsign.com.br**. Para testes, use o ambiente **sandbox** do ZapSign e deixe "Modo de testes" marcado.
2. No ZapSign, em **Configurações → Integração (API)**, copie o **token** e cole no sistema.
3. Clique em **Salvar** e cadastre o **webhook** no ZapSign: a URL e o header `x-webhook-token` que o sistema mostra.
4. Desligue a assinatura na ficha em **Configurações → Contrato**. A partir daí, em **Matrículas**, aprovar gera o contrato e o botão **Enviar p/ assinatura** manda pelo ZapSign.

---

## Checklist de implantação de um cliente

- [ ] Cliente criou a conta e a academia, e te convidou como Administrador
- [ ] Dojôs cadastrados (Dojôs)
- [ ] Planos com valores (Configurações → Planos)
- [ ] Texto do contrato revisado (Configurações → Contrato) e assinatura na ficha ligada
- [ ] Multa, juros e dia de vencimento conferidos (Configurações → Academia)
- [ ] Asaas: chave + webhook (teste com R$ 5,00 no sandbox)
- [ ] WhatsApp: provedor configurado + teste enviado (e templates aprovados, se for Meta)
- [ ] Ficha de teste enviada pelo link → aprovada → aluno ativo
- [ ] Link de matrícula enviado para os pais 🎉
