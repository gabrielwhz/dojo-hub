alter table public.plataforma_config
  add column if not exists repasse_modo text not null default 'a_cada_pagamento';

do $$
begin
  alter table public.plataforma_config
    add constraint plataforma_config_repasse_modo_check check (repasse_modo in ('a_cada_pagamento', 'diario'));
exception when duplicate_object then null;
end $$;

update public.plataforma_config set repasse_modo = 'a_cada_pagamento' where repasse_modo is null;

select 'Migration 17 aplicada: repasse na hora em que o pagamento cai.' as resultado;
