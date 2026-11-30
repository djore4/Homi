-- Despesas pagas da conta conjunta: entram nos relatórios (total, categorias,
-- tendência) mas não na conta corrente entre os dois. paid_by passa a aceitar 'joint'.
alter table public.casa_expenses drop constraint if exists casa_expenses_paid_by_check;
alter table public.casa_expenses
  add constraint casa_expenses_paid_by_check check (paid_by in ('a', 'b', 'joint'));
