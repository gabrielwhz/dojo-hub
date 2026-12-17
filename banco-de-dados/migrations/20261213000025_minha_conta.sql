insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatares', 'avatares', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists avatares_select on storage.objects;
create policy avatares_select on storage.objects for select to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatares_insert on storage.objects;
create policy avatares_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatares_update on storage.objects;
create policy avatares_update on storage.objects for update to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatares_delete on storage.objects;
create policy avatares_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);

create or replace function public.exame_trg_regras()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.academy_id is distinct from old.academy_id or (new.owner_id is distinct from old.owner_id and coalesce(current_setting('app.transferir_autor', true), '') <> 'sim') then
    raise exception 'Não é permitido mudar a academia ou o professor mestre do exame.';
  end if;
  if new.componentes is distinct from old.componentes or new.media_minima is distinct from old.media_minima
     or new.casas_decimais is distinct from old.casas_decimais or new.arredondamento is distinct from old.arredondamento then
    for r in select a.id from exame_atletas a join exame_baterias b on b.id = a.bateria_id
             where a.exame_id = new.id and b.status = 'finalizada' loop
      perform exame_recalcular_resultado(r.id);
    end loop;
  end if;
  return new;
end $$;

create or replace function public.exame_trg_atleta_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not exame_e_mestre(new.exame_id) then
      new.bateria_id := null; new.mesa_id := null; new.ordem := 0; new.faltou := false; new.presenca := 'pendente';
    end if;
    new.graduacao_aplicada_em := null;
    if new.aluno_id is not null and not exists (
      select 1 from alunos al join exames e on e.academy_id = al.academy_id where al.id = new.aluno_id and e.id = new.exame_id) then
      raise exception 'Este aluno não é desta academia.';
    end if;
  else
    if new.exame_id is distinct from old.exame_id or (new.created_by is distinct from old.created_by and coalesce(current_setting('app.transferir_autor', true), '') <> 'sim') then
      raise exception 'Não é permitido mudar o exame ou o autor do atleta.';
    end if;
    if new.graduacao_aplicada_em is distinct from old.graduacao_aplicada_em
       and coalesce(current_setting('app.aplicar_grad', true), '') <> '1' then
      new.graduacao_aplicada_em := old.graduacao_aplicada_em;
    end if;
    if not exame_e_mestre(new.exame_id) and coalesce(current_setting('app.presenca', true), '') <> '1' and (
         new.bateria_id is distinct from old.bateria_id or new.mesa_id is distinct from old.mesa_id
      or new.ordem is distinct from old.ordem or new.faltou is distinct from old.faltou
      or new.presenca is distinct from old.presenca) then
      raise exception 'Só o professor mestre pode mudar avaliador, bateria ou falta.';
    end if;
    if new.presenca is distinct from old.presenca then
      new.faltou := new.presenca = 'ausente';
    elsif new.faltou is distinct from old.faltou then
      new.presenca := case when new.faltou then 'ausente' when old.presenca = 'ausente' then 'presente' else old.presenca end;
    end if;
  end if;
  if new.mesa_id is not null then select bateria_id into new.bateria_id from exame_mesas where id = new.mesa_id; end if;
  return new;
end $$;

create or replace function public.camp_trg_competicao()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not tem_papel(new.academy_id, papeis_ensino()) then raise exception 'Sem permissão para criar competições nesta academia.'; end if;
    new.status := 'inscricoes'; new.iniciada_em := null; new.finalizada_em := null;
    return new;
  end if;
  if new.academy_id is distinct from old.academy_id or (new.owner_id is distinct from old.owner_id and coalesce(current_setting('app.transferir_autor', true), '') <> 'sim') then
    raise exception 'Não é permitido mudar a academia ou o organizador da competição.';
  end if;
  if new.status is distinct from old.status and coalesce(current_setting('shiai.mudar_fase', true), '') <> 'sim' then
    raise exception 'Use os botões de iniciar, finalizar ou reabrir a competição.';
  end if;
  return new;
end $$;

create or replace function public.camp_trg_atleta()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.cadastrado_por_nome := nome_da_pessoa((select academy_id from camp_competicoes where id = new.competicao_id), new.created_by);
    if new.aluno_id is not null and not exists (
      select 1 from alunos al join camp_competicoes x on x.academy_id = al.academy_id where al.id = new.aluno_id and x.id = new.competicao_id) then
      raise exception 'Este aluno não é desta academia.';
    end if;
  elsif (new.created_by is distinct from old.created_by and coalesce(current_setting('app.transferir_autor', true), '') <> 'sim') or new.competicao_id is distinct from old.competicao_id then
    raise exception 'Não é permitido mudar a competição ou o autor do atleta.';
  end if;
  return new;
end $$;

create or replace function public.excluir_minha_conta(p_senha text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := auth.uid();
  v_erro text;
  v_academia text;
begin
  if v_uid is null then raise exception 'Faça login novamente.'; end if;
  v_erro := conferir_senha(p_senha);
  if v_erro is not null then raise exception '%', v_erro; end if;

  select a.nome into v_academia from academy_members m join academies a on a.id = m.academy_id
   where m.user_id = v_uid and m.papel = 'dono' limit 1;
  if v_academia is not null then
    raise exception 'Você é dono da academia "%". Exclua a academia em Configurações antes de excluir a sua conta.', v_academia;
  end if;

  perform set_config('app.transferir_autor', 'sim', true);
  update exames e set owner_id = d.user_id
    from academy_members d where d.academy_id = e.academy_id and d.papel = 'dono' and e.owner_id = v_uid;
  update exame_atletas x set created_by = e.owner_id
    from exames e where e.id = x.exame_id and x.created_by = v_uid;
  update camp_competicoes c set owner_id = d.user_id
    from academy_members d where d.academy_id = c.academy_id and d.papel = 'dono' and c.owner_id = v_uid;
  update camp_atletas x set created_by = c.owner_id
    from camp_competicoes c where c.id = x.competicao_id and x.created_by = v_uid;
  perform set_config('app.transferir_autor', '', true);

  delete from auth.users where id = v_uid;
end $$;
revoke execute on function public.excluir_minha_conta(text) from public, anon;
grant execute on function public.excluir_minha_conta(text) to authenticated;
