-- =============================================================================
-- 09 · WHATSAPP PELA API OFICIAL DA META (templates)
-- =============================================================================
-- A Meta só permite iniciar conversas com TEMPLATES aprovados. Cada modelo de
-- mensagem passa a ter:
--   meta_template  → nome do template aprovado na Meta
--   meta_idioma    → idioma do template (pt_BR)
--   meta_variaveis → quais dados vão em {{1}}, {{2}}, ... (em ordem)
-- Para Z-API/Evolution continua valendo o texto livre (coluna "texto").
-- =============================================================================

alter table public.modelos_mensagem
  add column if not exists meta_template  text,
  add column if not exists meta_idioma    text not null default 'pt_BR',
  add column if not exists meta_variaveis text[] not null default '{}';

alter table public.mensagens_whatsapp
  add column if not exists variaveis       jsonb,
  add column if not exists meta_template   text,
  add column if not exists meta_idioma     text,
  add column if not exists meta_parametros text[];

-- Template padrão de cada gatilho (os textos estão em supabase/functions/_shared/metaTemplates.ts)
create or replace function public.meta_template_padrao(p_gatilho public.gatilho_mensagem, out nome text, out variaveis text[])
language sql immutable as $$
  select t.nome, t.vars from (values
    ('matricula_recebida'::public.gatilho_mensagem,    'dojo_matricula_recebida',     array['responsavel_nome','aluno_nome','academia_nome']),
    ('contrato_para_assinar'::public.gatilho_mensagem, 'dojo_contrato_assinatura',    array['responsavel_nome','aluno_nome','academia_nome','link_assinatura']),
    ('cobranca_gerada'::public.gatilho_mensagem,       'dojo_mensalidade_disponivel', array['responsavel_nome','aluno_nome','competencia','valor','vencimento','link_boleto']),
    ('lembrete_antes'::public.gatilho_mensagem,        'dojo_lembrete_vencimento',    array['responsavel_nome','aluno_nome','valor','vencimento','link_boleto']),
    ('vence_hoje'::public.gatilho_mensagem,            'dojo_vence_hoje',             array['responsavel_nome','aluno_nome','valor','link_boleto']),
    ('atraso'::public.gatilho_mensagem,                'dojo_mensalidade_atraso',     array['responsavel_nome','aluno_nome','competencia','vencimento','link_boleto']),
    ('pagamento_confirmado'::public.gatilho_mensagem,  'dojo_pagamento_confirmado',   array['responsavel_nome','aluno_nome','competencia'])
  ) as t(g, nome, vars) where t.g = p_gatilho
$$;

-- Preenche o template padrão em modelos novos (inclusive os de academias novas)
create or replace function public.trg_modelo_meta_padrao()
returns trigger language plpgsql as $$
declare p record;
begin
  if new.meta_template is null then
    select * into p from public.meta_template_padrao(new.gatilho);
    new.meta_template := p.nome;
    if coalesce(array_length(new.meta_variaveis, 1), 0) = 0 then new.meta_variaveis := p.variaveis; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_modelos_mensagem_meta on public.modelos_mensagem;
create trigger trg_modelos_mensagem_meta before insert on public.modelos_mensagem
  for each row execute function public.trg_modelo_meta_padrao();

-- Modelos que já existem
update public.modelos_mensagem m set
  meta_template  = (public.meta_template_padrao(m.gatilho)).nome,
  meta_variaveis = (public.meta_template_padrao(m.gatilho)).variaveis
where m.meta_template is null;

-- Enfileirar: guarda também os parâmetros do template
create or replace function public.enfileirar_mensagem(
  p_academy uuid, p_gatilho public.gatilho_mensagem, p_dias int,
  p_responsavel uuid, p_vars jsonb, p_chave text,
  p_cobranca uuid default null, p_contrato uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  mo public.modelos_mensagem; r public.responsaveis; v_id uuid; v_params text[];
begin
  select * into mo from modelos_mensagem
   where academy_id = p_academy and gatilho = p_gatilho and dias = p_dias and ativo;
  if mo.id is null then return null; end if;                      -- gatilho desligado
  select * into r from responsaveis where id = p_responsavel;
  if r.id is null or not r.whatsapp_autorizado or r.telefone is null then return null; end if;

  -- A Meta não aceita parâmetro vazio, quebra de linha nem espaços em sequência
  select array_agg(coalesce(nullif(regexp_replace(trim(coalesce(p_vars ->> v, '')), '\s+', ' ', 'g'), ''), '-') order by ord)
    into v_params
  from unnest(mo.meta_variaveis) with ordinality as x(v, ord);

  insert into mensagens_whatsapp (academy_id, responsavel_id, cobranca_id, contrato_id, gatilho,
                                  telefone, texto, chave_dedup, variaveis, meta_template, meta_idioma, meta_parametros)
  values (p_academy, r.id, p_cobranca, p_contrato, p_gatilho,
          case when length(r.telefone) <= 11 then '55' || r.telefone else r.telefone end,
          preenche_variaveis(mo.texto, p_vars), p_chave,
          p_vars, mo.meta_template, mo.meta_idioma, coalesce(v_params, '{}'))
  on conflict (chave_dedup) do nothing
  returning id into v_id;
  return v_id;
end $$;
