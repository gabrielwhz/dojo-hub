insert into public.admins_plataforma (user_id)
select id from auth.users where lower(email) = lower('EMAIL_DO_ADMIN@exemplo.com')
on conflict (user_id) do nothing;

select u.email, a.criado_em
from public.admins_plataforma a
join auth.users u on u.id = a.user_id
order by a.criado_em;
