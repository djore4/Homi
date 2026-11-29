-- NIF do fornecedor (lido do QR fiscal da fatura): permite pré-preencher
-- descrição, categoria e divisão quando volta a aparecer o mesmo fornecedor.
alter table public.casa_expenses add column if not exists supplier_nif text;
create index if not exists casa_expenses_supplier_nif_idx on public.casa_expenses (supplier_nif, created_at desc);
