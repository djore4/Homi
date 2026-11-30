-- Contratos e fidelizações (internet, telemóvel, seguros, ginásio…) e avisos dispensados.
-- Os prazos e avisos são calculados na app; aqui só ficam os dados.

create table public.casa_contracts (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (length(trim(provider)) > 0),
  category text not null default 'outros',
  holder text not null check (holder in ('a', 'b', 'joint')),
  supplier_nif text,                    -- liga às faturas lidas pelo QR
  monthly_price numeric(10, 2) check (monthly_price is null or monthly_price >= 0),
  start_date date,
  end_date date,                        -- fim da fidelização / próxima renovação
  auto_renew boolean not null default true,
  renew_months integer not null default 12 check (renew_months between 1 and 60),
  notice_days integer not null default 30 check (notice_days between 0 and 365),
  customer_number text,
  notes text,
  file_path text,                       -- PDF do contrato (bucket casa-invoices)
  recurring_id uuid references public.casa_recurring (id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index casa_contracts_nif_idx on public.casa_contracts (supplier_nif);

alter table public.casa_contracts enable row level security;
create policy "casa: membros tudo" on public.casa_contracts
  for all to authenticated
  using ((select public.casa_is_member())) with check ((select public.casa_is_member()));

-- avisos que cada pessoa já viu e dispensou (chave estável gerada na app)
create table public.casa_notice_dismissed (
  email text not null default lower(auth.jwt() ->> 'email'),
  key text not null,
  dismissed_at timestamptz not null default now(),
  primary key (email, key)
);
alter table public.casa_notice_dismissed enable row level security;
create policy "casa: os meus avisos" on public.casa_notice_dismissed
  for all to authenticated
  using ((select public.casa_is_member()) and email = lower((select auth.jwt() ->> 'email')))
  with check ((select public.casa_is_member()) and email = lower((select auth.jwt() ->> 'email')));
