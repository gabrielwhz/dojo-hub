do $$
declare
  v_url  text := 'https://tjitjmimepbveuypklxi.supabase.co';
  v_chave text := 'COLE_AQUI_A_CHAVE_SECRETA_DO_PROJETO';
  v_id uuid;
begin
  if v_chave like 'COLE_AQUI%' then
    raise exception 'Troque COLE_AQUI_A_CHAVE_SECRETA_DO_PROJETO pela chave secreta do projeto antes de rodar.';
  end if;

  select id into v_id from vault.secrets where name = 'project_url';
  if v_id is null then perform vault.create_secret(v_url, 'project_url');
  else perform vault.update_secret(v_id, v_url); end if;

  select id into v_id from vault.secrets where name = 'service_role_key';
  if v_id is null then perform vault.create_secret(v_chave, 'service_role_key');
  else perform vault.update_secret(v_id, v_chave); end if;
end $$;

select name from vault.secrets where name in ('project_url', 'service_role_key');
