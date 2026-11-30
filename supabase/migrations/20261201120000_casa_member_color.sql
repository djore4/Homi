-- Cada membro escolhe a sua cor; os dois nunca podem ter a mesma (índice único + validação na função).
alter table public.casa_members add column if not exists color text;
update public.casa_members set color = case slot when 'a' then '#e8603f' else '#1f9a80' end where color is null;
alter table public.casa_members add constraint casa_members_color_hex check (color ~ '^#[0-9a-f]{6}$');
create unique index if not exists casa_members_color_uniq on public.casa_members (color);

-- membros novos (inseridos no SQL editor sem cor) usam a cor por defeito do lugar, na app e aqui
create or replace function public.casa_member_color(m public.casa_members)
returns text language sql immutable set search_path = '' as $$
  select coalesce(m.color, case m.slot when 'a' then '#e8603f' else '#1f9a80' end);
$$;

create or replace function public.casa_set_my_color(p_color text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := lower(btrim(p_color));
  me text := lower((select auth.jwt() ->> 'email'));
begin
  if not public.casa_is_member() then
    raise exception 'sem acesso';
  end if;
  if c !~ '^#[0-9a-f]{6}$' then
    raise exception 'cor inválida';
  end if;
  if exists (select 1 from public.casa_members m where public.casa_member_color(m) = c and m.email <> me) then
    raise exception 'cor já escolhida pela outra pessoa' using errcode = 'unique_violation';
  end if;
  update public.casa_members set color = c where email = me;
end;
$$;
revoke all on function public.casa_set_my_color(text) from public, anon;
grant execute on function public.casa_set_my_color(text) to authenticated;
