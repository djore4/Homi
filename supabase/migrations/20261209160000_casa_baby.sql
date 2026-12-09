-- Bebé: registo de mamadas, biberões, extrações, fraldas, sono, medidas, temperatura,
-- medicamentos, banhos e notas de um filho (casa_kids).
-- Uma só tabela com `kind` + `data` (jsonb): cada tipo guarda os seus campos (ver src/lib/baby.ts).
-- Mamada e sono podem estar "a decorrer": end_at a null, e os dois telemóveis veem o cronómetro.

alter table public.casa_kids add column if not exists birth_date date;

create table public.casa_baby_log (
  id uuid primary key default gen_random_uuid(),
  kid text not null references public.casa_kids (slot) on delete cascade,
  kind text not null check (kind in ('feed', 'bottle', 'pump', 'diaper', 'sleep', 'growth', 'temp', 'med', 'bath', 'note')),
  at timestamptz not null default now(),
  end_at timestamptz,
  data jsonb not null default '{}'::jsonb,
  note text,
  author text default public.casa_my_slot() check (author in ('a', 'b')),
  created_at timestamptz not null default now(),
  check (end_at is null or end_at >= at)
);
create index casa_baby_log_kid_at_idx on public.casa_baby_log (kid, at desc);

alter table public.casa_baby_log enable row level security;
create policy "casa: membros tudo" on public.casa_baby_log
  for all to authenticated
  using ((select public.casa_is_member())) with check ((select public.casa_is_member()));

-- o registo atualiza-se sozinho no outro telemóvel (ex.: mamada a decorrer)
alter publication supabase_realtime add table public.casa_baby_log;
