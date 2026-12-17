select t.tablename as tabela, t.rowsecurity as rls_ligado,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = t.tablename) as regras
from pg_tables t
where t.schemaname = 'public'
order by t.rowsecurity, t.tablename;

select id as bucket, public as publico, file_size_limit as limite_bytes
from storage.buckets
order by id;

select count(*) as funcoes_publicas
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public';
