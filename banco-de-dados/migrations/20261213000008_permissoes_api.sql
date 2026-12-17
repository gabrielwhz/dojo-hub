grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to authenticated, service_role;

revoke all on all tables in schema public from anon;

grant execute on all functions in schema public to authenticated, service_role;
grant execute on function public.dojo_publico(uuid)                                   to anon;
grant execute on function public.enviar_ficha_matricula(uuid, jsonb, jsonb, boolean)  to anon;
grant execute on function public.ranking_publico_academia(text)                       to anon;
grant execute on function public.ranking_publico(text, char, text, text, uuid, int)   to anon;

revoke execute on function public.baixar_cobranca_gateway(text, numeric, date, public.forma_pagamento, text) from authenticated;
revoke execute on function public.obter_integracao(uuid, text)                       from authenticated;
revoke execute on function public.pegar_mensagens_pendentes(int)                     from authenticated;
revoke execute on function public.marcar_mensagem(uuid, boolean, text, text)         from authenticated;
revoke execute on function public.agendar_lembretes_cobranca()                       from authenticated;
revoke execute on function public.enfileirar_mensagem(uuid, public.gatilho_mensagem, int, uuid, jsonb, text, uuid, uuid) from authenticated;
revoke execute on function public.vars_cobranca(uuid)                                from authenticated;
revoke execute on function public.ranking_seed_tipos(uuid)                           from authenticated;
do $$ begin
  revoke execute on function public.chamar_edge_function(text, jsonb) from authenticated;
exception when undefined_function then null; end $$;

alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

select 'Permissões aplicadas ✅' as resultado;
