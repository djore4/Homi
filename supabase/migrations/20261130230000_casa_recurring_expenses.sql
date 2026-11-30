-- Despesas fixas mensais: modelos que são lançados como despesa no dia 1 de cada mês.
-- O lançamento é idempotente (last_month): corre todos os dias via pg_cron e também
-- quando a app abre, por isso recupera meses em falta se algum dia o job falhar.
-- Apagar uma despesa já lançada NÃO a volta a lançar.

create table public.casa_recurring (
  id uuid primary key default gen_random_uuid(),
  description text not null check (length(trim(description)) > 0),
  category text not null default 'outros',
  amount numeric(10, 2) not null check (amount > 0),
  paid_by text not null check (paid_by in ('a', 'b', 'joint')),
  split_pct integer not null default 50 check (split_pct between 0 and 100),
  start_month date not null check (extract(day from start_month) = 1),
  last_month date,               -- último mês já lançado
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.casa_recurring enable row level security;
create policy "casa: membros tudo" on public.casa_recurring
  for all to authenticated
  using ((select public.casa_is_member())) with check ((select public.casa_is_member()));

alter table public.casa_expenses
  add column if not exists recurring_id uuid references public.casa_recurring (id) on delete set null;
alter table public.casa_expenses drop constraint if exists casa_expenses_source_check;
alter table public.casa_expenses
  add constraint casa_expenses_source_check check (source in ('manual', 'ia', 'fixa'));

-- Lança, para cada modelo ativo, todos os meses em falta até ao mês atual (hora de Lisboa).
create function public.casa_launch_recurring()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  m date;
  cur date := date_trunc('month', (now() at time zone 'Europe/Lisbon'))::date;
  n integer := 0;
begin
  -- chamado pela app: só membros; pelo pg_cron (sem utilizador) passa
  if auth.uid() is not null and not public.casa_is_member() then
    raise exception 'sem acesso';
  end if;

  for r in
    select * from public.casa_recurring
    where active and start_month <= cur and (last_month is null or last_month < cur)
    for update skip locked
  loop
    m := coalesce((r.last_month + interval '1 month')::date, r.start_month);
    while m <= cur loop
      insert into public.casa_expenses
        (description, category, amount, date, paid_by, split_pct, source, recurring_id)
      values (r.description, r.category, r.amount, m, r.paid_by, r.split_pct, 'fixa', r.id);
      n := n + 1;
      m := (m + interval '1 month')::date;
    end loop;
    update public.casa_recurring set last_month = cur where id = r.id;
  end loop;
  return n;
end;
$$;
revoke all on function public.casa_launch_recurring() from public, anon;
grant execute on function public.casa_launch_recurring() to authenticated;

-- todos os dias às 00:15 UTC (cobre o dia 1 em Lisboa, inverno e verão)
select cron.schedule('casa-recurring-daily', '15 0 * * *', $$select public.casa_launch_recurring()$$);
