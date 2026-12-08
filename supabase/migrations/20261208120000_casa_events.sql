-- Agenda da família: férias, consultas, escola, aniversários… partilhada pelos dois.
-- Um evento ocupa um ou mais dias (start_date..end_date); pode ter hora e repetir-se (anos, meses, semanas).
-- As repetições são expandidas na app; aqui só fica o evento original.

create table public.casa_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  kind text not null default 'outro'
    check (kind in ('ferias', 'saude', 'escola', 'festa', 'trabalho', 'casa', 'outro')),
  who text not null default 'todos' check (who in ('a', 'b', 'todos', 'filhos')),
  start_date date not null,
  end_date date not null,
  start_time time,                    -- null = dia inteiro
  end_time time,
  repeat text not null default 'none' check (repeat in ('none', 'weekly', 'monthly', 'yearly')),
  location text,
  notes text,
  author text default public.casa_my_slot() check (author in ('a', 'b')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index casa_events_start_idx on public.casa_events (start_date);

alter table public.casa_events enable row level security;
create policy "casa: membros tudo" on public.casa_events
  for all to authenticated
  using ((select public.casa_is_member())) with check ((select public.casa_is_member()));

-- o calendário atualiza-se sozinho quando a outra pessoa marca algo
alter publication supabase_realtime add table public.casa_events;

-- evento novo aparece no sino da outra pessoa
create function public.casa_act_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  emoji text := case new.kind
    when 'ferias' then '🏖️' when 'saude' then '🩺' when 'escola' then '🎒' when 'festa' then '🎉'
    when 'trabalho' then '💼' when 'casa' then '🏠' else '📅' end;
  quando text := to_char(new.start_date, 'DD/MM')
    || case when new.end_date > new.start_date then ' a ' || to_char(new.end_date, 'DD/MM') else '' end
    || case when new.start_time is not null then ' às ' || to_char(new.start_time, 'HH24:MI') else '' end;
begin
  perform public.casa_log('event_add', new.id, emoji, 'Na agenda: ' || new.title, quando,
    '/agenda/?dia=' || new.start_date);
  return null;
end;
$$;
create trigger casa_act_event after insert on public.casa_events
  for each row execute function public.casa_act_event();
