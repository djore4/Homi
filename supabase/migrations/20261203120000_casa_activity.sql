-- Atividade: o que uma pessoa faz (despesas, acertos, listas, contratos) aparece nos avisos da outra.
-- Gerado por triggers na base de dados, por isso funciona seja qual for o ecrã/dispositivo usado.
-- O lançamento automático das despesas fixas (pg_cron, sem utilizador) não gera atividade:
-- já há um aviso próprio para isso. Marcar itens como feitos também não (seria ruído no supermercado).

create table public.casa_activity (
  id uuid primary key default gen_random_uuid(),
  actor text not null check (actor in ('a', 'b')),   -- lugar de quem fez
  kind text not null,                                -- expense_add, expense_edit, expense_del, settlement, list_add, list_del, items_add, contract_add, recurring_add
  ref_id uuid,                                       -- registo afetado (agrupa itens da mesma lista)
  emoji text not null default '🔔',
  title text not null,
  body text not null default '',
  href text not null default '/',
  n integer not null default 1,                      -- itens agrupados
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index casa_activity_updated_idx on public.casa_activity (updated_at desc);

alter table public.casa_activity enable row level security;
-- só leitura: quem escreve são os triggers (security definer)
create policy "casa: membros veem atividade" on public.casa_activity
  for select to authenticated using ((select public.casa_is_member()));

-- tempo real no sino (respeita a RLS)
alter publication supabase_realtime add table public.casa_activity;

-- ---------- helpers ----------
create function public.casa_my_slot()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select slot from public.casa_members where email = lower((select auth.jwt() ->> 'email'));
$$;
revoke all on function public.casa_my_slot() from public, anon;
grant execute on function public.casa_my_slot() to authenticated;

create function public.casa_eur(v numeric)
returns text language sql immutable set search_path = '' as $$
  select replace(to_char(v, 'FM999999990.00'), '.', ',') || ' €';
$$;

create function public.casa_member_name(p_slot text)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select name from public.casa_members where slot = p_slot),
                  case p_slot when 'joint' then 'Conta conjunta' else 'Pessoa ' || upper(p_slot) end);
$$;
revoke all on function public.casa_member_name(text) from public, anon;

create function public.casa_log(p_kind text, p_ref uuid, p_emoji text, p_title text, p_body text, p_href text, p_n integer default 1)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := public.casa_my_slot();
begin
  if me is null then return; end if;  -- pg_cron / service role: não é "alguém"
  insert into public.casa_activity (actor, kind, ref_id, emoji, title, body, href, n)
  values (me, p_kind, p_ref, p_emoji, p_title, coalesce(p_body, ''), p_href, p_n);
  delete from public.casa_activity where updated_at < now() - interval '90 days';
end;
$$;
revoke all on function public.casa_log(text, uuid, text, text, text, text, integer) from public, anon, authenticated;

-- ---------- despesas ----------
create function public.casa_act_expense()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record := coalesce(new, old);
  who text := public.casa_member_name(r.paid_by);
  changes text[] := '{}';
begin
  if tg_op = 'INSERT' then
    if new.source = 'fixa' then return null; end if;
    perform public.casa_log('expense_add', new.id, '🧾', 'Nova despesa: ' || new.description,
      public.casa_eur(new.amount) || ' · pago por ' || who,
      '/despesas/editar/?id=' || new.id);
  elsif tg_op = 'UPDATE' then
    if new.amount is distinct from old.amount then
      changes := changes || (public.casa_eur(old.amount) || ' → ' || public.casa_eur(new.amount));
    end if;
    if new.paid_by is distinct from old.paid_by then
      changes := changes || ('agora pago por ' || who);
    end if;
    if new.split_pct is distinct from old.split_pct then
      changes := changes || 'divisão alterada';
    end if;
    if new.date is distinct from old.date then
      changes := changes || ('data ' || to_char(new.date, 'DD/MM'));
    end if;
    if new.description is distinct from old.description then
      changes := changes || ('antes "' || old.description || '"');
    end if;
    if new.category is distinct from old.category then
      changes := changes || 'categoria alterada';
    end if;
    if cardinality(changes) = 0 then return null; end if;  -- ex.: ligação a despesa fixa
    perform public.casa_log('expense_edit', new.id, '✏️', 'Despesa alterada: ' || new.description,
      array_to_string(changes, ' · '), '/despesas/editar/?id=' || new.id);
  else
    perform public.casa_log('expense_del', old.id, '🗑️', 'Despesa apagada: ' || old.description,
      public.casa_eur(old.amount) || ' · pago por ' || who, '/');
  end if;
  return null;
end;
$$;
create trigger casa_act_expense after insert or update or delete on public.casa_expenses
  for each row execute function public.casa_act_expense();

-- ---------- acertos ----------
create function public.casa_act_settlement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.casa_log('settlement', new.id, '🤝', 'Acerto de contas',
    public.casa_member_name(new.from_slot) || ' pagou ' || public.casa_eur(new.amount) || ' a ' || public.casa_member_name(new.to_slot),
    '/');
  return null;
end;
$$;
create trigger casa_act_settlement after insert on public.casa_settlements
  for each row execute function public.casa_act_settlement();

-- ---------- listas ----------
create function public.casa_act_list()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.casa_log('list_add', new.id, new.emoji, 'Nova lista: ' || new.name, '', '/listas/ver/?id=' || new.id);
  else
    perform public.casa_log('list_del', old.id, old.emoji, 'Lista apagada: ' || old.name, '', '/listas/');
  end if;
  return null;
end;
$$;
create trigger casa_act_list after insert or delete on public.casa_lists
  for each row execute function public.casa_act_list();

-- Itens: um aviso por lista, por inserção (colar 10 linhas = 1 aviso). Itens acrescentados à mesma
-- lista nas 2 horas seguintes juntam-se ao mesmo aviso, enquanto a outra pessoa não o tiver visto.
create function public.casa_act_items()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text := public.casa_my_slot();
  other_email text;
  g record;
  existing public.casa_activity;
  all_texts text;
  cnt integer;
begin
  if me is null then return null; end if;
  select email into other_email from public.casa_members where slot <> me limit 1;

  for g in
    select n.list_id, l.name, l.emoji, count(*)::int as cnt, string_agg(n.text, ', ' order by n.created_at) as texts
    from new_items n join public.casa_lists l on l.id = n.list_id
    group by n.list_id, l.name, l.emoji
  loop
    select * into existing from public.casa_activity a
    where a.kind = 'items_add' and a.ref_id = g.list_id and a.actor = me
      and a.updated_at > now() - interval '2 hours'
      and not exists (
        select 1 from public.casa_notice_dismissed d
        where d.email = other_email and d.key = 'act:' || a.id
      )
    order by a.updated_at desc
    limit 1;

    if found then
      cnt := existing.n + g.cnt;
      all_texts := existing.body || ', ' || g.texts;
      update public.casa_activity
      set n = cnt,
          title = cnt || ' itens em ' || g.name,
          body = left(all_texts, 160) || case when length(all_texts) > 160 then '…' else '' end,
          updated_at = now()
      where id = existing.id;
    else
      perform public.casa_log('items_add', g.list_id, g.emoji,
        case when g.cnt = 1 then 'Novo item em ' || g.name else g.cnt || ' itens em ' || g.name end,
        left(g.texts, 160) || case when length(g.texts) > 160 then '…' else '' end,
        '/listas/ver/?id=' || g.list_id, g.cnt);
    end if;
  end loop;
  return null;
end;
$$;
create trigger casa_act_items after insert on public.casa_list_items
  referencing new table as new_items
  for each statement execute function public.casa_act_items();

-- ---------- contratos e despesas fixas ----------
create function public.casa_act_contract()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.casa_log('contract_add', new.id, '📄', 'Novo contrato: ' || new.provider,
    coalesce(public.casa_eur(new.monthly_price) || '/mês', ''), '/contratos/editar/?id=' || new.id);
  return null;
end;
$$;
create trigger casa_act_contract after insert on public.casa_contracts
  for each row execute function public.casa_act_contract();

create function public.casa_act_recurring()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.casa_log('recurring_add', new.id, '🔁', 'Nova despesa fixa: ' || new.description,
    public.casa_eur(new.amount) || '/mês · pago por ' || public.casa_member_name(new.paid_by),
    '/contratos/fixas/editar/?id=' || new.id);
  return null;
end;
$$;
create trigger casa_act_recurring after insert on public.casa_recurring
  for each row execute function public.casa_act_recurring();
