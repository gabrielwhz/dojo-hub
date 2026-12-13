// Templates de WhatsApp para a API oficial da Meta (categoria UTILITY, pt_BR).
// Os nomes e a ordem das variáveis precisam bater com a tabela modelos_mensagem
// (colunas meta_template e meta_variaveis), preenchida pelo banco.
// Regras da Meta: variável não pode abrir nem fechar o texto, nem ficar colada
// em outra variável, e cada variável precisa de um exemplo.

export type TemplateMeta = { nome: string; gatilho: string; texto: string; exemplos: string[] }

export const TEMPLATES_META: TemplateMeta[] = [
  {
    nome: 'dojo_matricula_recebida', gatilho: 'matricula_recebida',
    texto: 'Olá, {{1}}! Recebemos a ficha de matrícula de {{2}} na {{3}}. Em breve enviaremos o contrato para assinatura.',
    exemplos: ['Maria', 'João', 'Academia Bushido'],
  },
  {
    nome: 'dojo_contrato_assinatura', gatilho: 'contrato_para_assinar',
    texto: 'Olá, {{1}}! O contrato de matrícula de {{2}} na {{3}} está pronto. Para assinar, acesse {{4}} (serão pedidas uma selfie e uma foto do documento).',
    exemplos: ['Maria', 'João', 'Academia Bushido', 'https://app.zapsign.co/verificar/abc123'],
  },
  {
    nome: 'dojo_mensalidade_disponivel', gatilho: 'cobranca_gerada',
    texto: 'Olá, {{1}}! A mensalidade de {{2}} referente a {{3}}, no valor de {{4}}, vence em {{5}}. Para pagar com boleto ou PIX, acesse {{6}} e siga as instruções.',
    exemplos: ['Maria', 'João', '01/2027', 'R$ 150,00', '10/01/2027', 'https://www.asaas.com/i/abc123'],
  },
  {
    nome: 'dojo_lembrete_vencimento', gatilho: 'lembrete_antes',
    texto: 'Oi, {{1}}! Lembrete: a mensalidade de {{2}}, no valor de {{3}}, vence em {{4}}. Pague pelo link {{5}} e desconsidere se já pagou.',
    exemplos: ['Maria', 'João', 'R$ 150,00', '10/01/2027', 'https://www.asaas.com/i/abc123'],
  },
  {
    nome: 'dojo_vence_hoje', gatilho: 'vence_hoje',
    texto: 'Oi, {{1}}! A mensalidade de {{2}}, no valor de {{3}}, vence hoje. Pague pelo link {{4}} e desconsidere se já pagou.',
    exemplos: ['Maria', 'João', 'R$ 150,00', 'https://www.asaas.com/i/abc123'],
  },
  {
    nome: 'dojo_mensalidade_atraso', gatilho: 'atraso',
    texto: 'Olá, {{1}}. Não identificamos o pagamento da mensalidade de {{2}} referente a {{3}}, vencida em {{4}}. Acesse a segunda via em {{5}} ou fale com a academia.',
    exemplos: ['Maria', 'João', '01/2027', '10/01/2027', 'https://www.asaas.com/i/abc123'],
  },
  {
    nome: 'dojo_pagamento_confirmado', gatilho: 'pagamento_confirmado',
    texto: 'Pagamento recebido! Obrigado, {{1}}. A mensalidade de {{2}} referente a {{3}} está quitada.',
    exemplos: ['Maria', 'João', '01/2027'],
  },
]
