-- =============================================================================
-- 06 · FUNÇÕES DE APOIO ÀS TELAS
-- =============================================================================

-- Equipe da academia com e-mail (auth.users não é acessível pelo app)
create or replace function public.equipe_academia(p_academy uuid)
returns table (id uuid, user_id uuid, email text, papel public.papel_membro, dojo_id uuid,
               dojo_nome text, nome_exibicao text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, m.user_id, u.email::text, m.papel, m.dojo_id, d.nome, m.nome_exibicao, m.created_at
  from academy_members m
  join auth.users u on u.id = m.user_id
  left join dojos d on d.id = m.dojo_id
  where m.academy_id = p_academy and tem_papel(p_academy)
  order by m.papel, u.email
$$;
revoke execute on function public.equipe_academia(uuid) from public, anon;
grant  execute on function public.equipe_academia(uuid) to authenticated;

-- Números do painel inicial (respeita o dojô selecionado e o papel do usuário)
create or replace function public.painel_resumo(p_academy uuid, p_dojo uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_hoje date := hoje_academia(p_academy);
  v_ini date := date_trunc('month', v_hoje)::date;
  v_fin boolean := tem_papel(p_academy, papeis_financeiro());
  r jsonb;
begin
  if not acessa_dojo(p_academy, p_dojo) then raise exception 'Sem permissão'; end if;
  select jsonb_build_object(
    'alunos_ativos', (select count(*) from alunos where academy_id = p_academy and status = 'ativo'
                        and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)),
    'aguardando_aprovacao', (select count(*) from matriculas where academy_id = p_academy and status = 'aguardando_aprovacao'
                        and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)),
    'aguardando_assinatura', (select count(*) from matriculas where academy_id = p_academy and status = 'aguardando_assinatura'
                        and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)),
    'aniversariantes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'dia', extract(day from data_nascimento))
                              order by extract(day from data_nascimento)), '[]')
                        from alunos where academy_id = p_academy and status = 'ativo'
                          and extract(month from data_nascimento) = extract(month from v_hoje)
                          and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)),
    'financeiro', case when not v_fin then null else (
      select jsonb_build_object(
        'previsto_mes',  coalesce(sum(valor - desconto) filter (where status <> 'cancelada' and vencimento >= v_ini and vencimento < v_ini + interval '1 month'), 0),
        'recebido_mes',  coalesce(sum(valor_pago) filter (where status = 'paga' and pago_em >= v_ini and pago_em < v_ini + interval '1 month'), 0),
        'no_prazo',      coalesce(sum(valor - desconto) filter (where status = 'aberta' and vencimento >= v_hoje), 0),
        'pendente',      coalesce(sum(valor - desconto) filter (where status = 'aberta' and vencimento <  v_hoje), 0),
        'qtd_pendentes', count(*) filter (where status = 'aberta' and vencimento < v_hoje))
      from cobrancas where academy_id = p_academy and (p_dojo is null or dojo_id = p_dojo) and acessa_dojo(academy_id, dojo_id)
    ) end
  ) into r;
  return r;
end $$;
revoke execute on function public.painel_resumo(uuid, uuid) from public, anon;
grant  execute on function public.painel_resumo(uuid, uuid) to authenticated;

-- Cadastro manual pelo ADM (sem passar pelo link público): reaproveita a ficha
create or replace function public.matricula_manual(p_dojo uuid, p_aluno jsonb, p_responsavel jsonb default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare d public.dojos; v_id uuid;
begin
  select * into d from dojos where id = p_dojo;
  if d.id is null or not acessa_dojo(d.academy_id, d.id, papeis_gestao()) then
    raise exception 'Sem permissão neste dojô';
  end if;
  -- usa a mesma validação da ficha online, mesmo com o link público desligado
  update dojos set matricula_online_ativa = true where id = d.id and not d.matricula_online_ativa;
  v_id := enviar_ficha_matricula(d.token_matricula, p_aluno, p_responsavel, true);
  update dojos set matricula_online_ativa = d.matricula_online_ativa where id = d.id;
  update matriculas set origem = 'manual', aceite_ip = null, aceite_user_agent = null where id = v_id;
  return v_id;
end $$;
revoke execute on function public.matricula_manual(uuid, jsonb, jsonb) from public, anon;
grant  execute on function public.matricula_manual(uuid, jsonb, jsonb) to authenticated;
