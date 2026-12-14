-- =============================================================================
-- 17 · REPASSE NA HORA
-- =============================================================================
-- Agora o dinheiro pode ir para a conta da academia assim que o pagamento cai
-- (modo "a_cada_pagamento", o padrão), em vez de só uma vez por dia.
-- A rotina diária das 10h continua rodando como rede de segurança: ela pega
-- qualquer saldo que tenha ficado para trás (ex.: uma transferência que falhou).
-- Pode rodar de novo sem problema.
-- =============================================================================

alter table public.plataforma_config
  add column if not exists repasse_modo text not null default 'a_cada_pagamento';

do $$
begin
  alter table public.plataforma_config
    add constraint plataforma_config_repasse_modo_check check (repasse_modo in ('a_cada_pagamento', 'diario'));
exception when duplicate_object then null;
end $$;

-- Quem já estava usando passa a receber na hora
update public.plataforma_config set repasse_modo = 'a_cada_pagamento' where repasse_modo is null;

select 'Migration 17 aplicada: repasse na hora em que o pagamento cai.' as resultado;
