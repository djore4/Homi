-- Categorias de despesa geridas pelos dois (antes eram 35, fixas no código).
-- Ficam 9 de base; qualquer membro pode criar mais, com nome e emoji.
-- As despesas, despesas fixas e contratos continuam a guardar a chave (`category`, texto).

create table public.casa_categories (
  id text primary key default gen_random_uuid()::text,
  label text not null check (length(trim(label)) > 0),
  emoji text not null check (length(emoji) between 1 and 16),
  color text not null default '#9aa5b1',
  sort integer not null default 100,
  created_at timestamptz not null default now()
);
create unique index casa_categories_label_idx on public.casa_categories (lower(trim(label)));

alter table public.casa_categories enable row level security;
create policy "casa: membros tudo" on public.casa_categories
  for all to authenticated
  using ((select public.casa_is_member())) with check ((select public.casa_is_member()));

insert into public.casa_categories (id, label, emoji, color, sort) values
  ('casa',         'Casa',         '🏠', '#2f9e8f', 10),
  ('contas',       'Contas',       '💡', '#f5b82e', 20),
  ('supermercado', 'Supermercado', '🛒', '#4caf50', 30),
  ('restaurantes', 'Restaurantes', '🍽️', '#e8863a', 40),
  ('transportes',  'Transportes',  '🚗', '#3f7cac', 50),
  ('saude',        'Saúde',        '💊', '#e0567f', 60),
  ('compras',      'Compras',      '🛍️', '#7e57c2', 70),
  ('lazer',        'Lazer',        '🎉', '#ab47bc', 80),
  ('outros',       'Outros',       '📦', '#9aa5b1', 999);

-- CORREÇÃO: `changes || 'texto'` era lido como array literal ("malformed array literal"),
-- por isso mudar a categoria ou a divisão de uma despesa falhava sempre ao guardar.
-- Além disso, a passagem para "Outros" quando se apaga uma categoria não gera aviso.
create or replace function public.casa_act_expense()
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
      changes := changes || 'divisão alterada'::text;
    end if;
    if new.date is distinct from old.date then
      changes := changes || ('data ' || to_char(new.date, 'DD/MM'));
    end if;
    if new.description is distinct from old.description then
      changes := changes || ('antes "' || old.description || '"');
    end if;
    if new.category is distinct from old.category and pg_trigger_depth() = 1 then
      changes := changes || 'categoria alterada'::text;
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

-- chaves antigas -> novas
create function pg_temp.casa_cat_map(k text) returns text language sql immutable as $$
  select case
    when k in ('renda', 'condominio', 'casa', 'manutencao', 'limpeza', 'impostos') then 'casa'
    when k in ('luz', 'gas', 'agua', 'internet', 'telemovel', 'seguros') then 'contas'
    when k in ('supermercado') then 'supermercado'
    when k in ('restaurantes', 'takeaway') then 'restaurantes'
    when k in ('transportes', 'combustivel', 'portagens', 'carro') then 'transportes'
    when k in ('saude', 'farmacia', 'ginasio', 'beleza') then 'saude'
    when k in ('roupa', 'eletronica', 'presentes') then 'compras'
    when k in ('lazer', 'streaming', 'viagens') then 'lazer'
    else 'outros'
  end;
$$;

-- (sem utilizador autenticado, a migração não gera avisos de atividade)
update public.casa_expenses set category = pg_temp.casa_cat_map(category);
update public.casa_recurring set category = pg_temp.casa_cat_map(category);
update public.casa_contracts set category = pg_temp.casa_cat_map(category);

-- apagar uma categoria passa o que lá estava para "Outros"; "Outros" não se apaga
create function public.casa_category_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.id = 'outros' then
    raise exception 'A categoria Outros não pode ser apagada';
  end if;
  update public.casa_expenses set category = 'outros' where category = old.id;
  update public.casa_recurring set category = 'outros' where category = old.id;
  update public.casa_contracts set category = 'outros' where category = old.id;
  return old;
end;
$$;
create trigger casa_category_deleted before delete on public.casa_categories
  for each row execute function public.casa_category_deleted();

-- as duas pessoas veem logo a categoria nova
alter publication supabase_realtime add table public.casa_categories;
