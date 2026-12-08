-- Filhos na agenda: cada um tem nome e cor, e um evento pode ser só de um deles (k1, k2).
-- Também: aniversários com 🎂 no sino.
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

-- aniversários (festa que se repete todos os anos) aparecem no sino com 🎂 e sem "a DD/MM"
create or replace function public.casa_act_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bday boolean := new.kind = 'festa' and new.repeat = 'yearly';
  emoji text := case when bday then '🎂' else case new.kind
    when 'ferias' then '🏖️' when 'saude' then '🩺' when 'escola' then '🎒' when 'festa' then '🎉'
    when 'trabalho' then '💼' when 'casa' then '🏠' else '📅' end end;
  quando text := to_char(new.start_date, 'DD/MM')
    || case when new.end_date > new.start_date then ' a ' || to_char(new.end_date, 'DD/MM') else '' end
    || case when new.start_time is not null then ' às ' || to_char(new.start_time, 'HH24:MI') else '' end;
begin
  perform public.casa_log('event_add', new.id, emoji,
    case when bday then 'Aniversário na agenda: ' else 'Na agenda: ' end || new.title,
    case when bday then 'Todos os anos a ' || to_char(new.start_date, 'DD/MM') else quando end,
    '/agenda/?dia=' || new.start_date);
  return null;
end;
$$;
