-- Filhos na agenda: cada um tem nome e cor, e um evento pode ser só de um deles (k1, k2).
-- "filhos" continua a querer dizer os dois.
-- Os nomes ficam na base de dados (não no código). Para configurar, no SQL editor:
--   insert into public.casa_kids (slot, name, color) values ('k1', 'Nome', '#d6457a'), ('k2', 'Nome', '#c98a12');

create table public.casa_kids (
  slot text primary key check (slot in ('k1', 'k2', 'k3', 'k4')),
  name text not null check (length(trim(name)) > 0),
  color text not null default '#d6457a'
);
alter table public.casa_kids enable row level security;
create policy "casa: membros tudo" on public.casa_kids
  for all to authenticated
  using ((select public.casa_is_member())) with check ((select public.casa_is_member()));

alter table public.casa_events drop constraint casa_events_who_check;
alter table public.casa_events add constraint casa_events_who_check
  check (who in ('a', 'b', 'todos', 'filhos', 'k1', 'k2', 'k3', 'k4'));
