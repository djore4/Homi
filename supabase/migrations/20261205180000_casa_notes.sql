-- Notas: parede de recados / escrita temporária, partilhada pelos dois.
-- Texto com formatação mínima (markdown: **negrito**, *itálico*, ~~riscado~~, # título, - lista, [ ] caixa).
-- Uma nota pode ter prazo (expires_at): passado o prazo, a app apaga-a ao abrir.

create table public.casa_notes (
  id uuid primary key default gen_random_uuid(),
  body text not null check (length(trim(body)) > 0),
  color text not null default 'yellow' check (color in ('yellow', 'pink', 'green', 'blue', 'purple', 'gray')),
  pinned boolean not null default false,
  author text default public.casa_my_slot() check (author in ('a', 'b')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index casa_notes_updated_idx on public.casa_notes (updated_at desc);

alter table public.casa_notes enable row level security;
create policy "casa: membros tudo" on public.casa_notes
  for all to authenticated
  using ((select public.casa_is_member())) with check ((select public.casa_is_member()));

-- a parede atualiza-se sozinha quando a outra pessoa escreve
alter publication supabase_realtime add table public.casa_notes;

-- nota nova aparece no sino da outra pessoa
create function public.casa_act_note()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  plain text := btrim(regexp_replace(regexp_replace(new.body, '(\*\*|~~|\*|^#+ |^- |\[[ xX]\] )', '', 'gn'), '\s+', ' ', 'g'));
begin
  perform public.casa_log('note_add', new.id, '🗒️', 'Nova nota',
    left(plain, 160) || case when length(plain) > 160 then '…' else '' end,
    '/listas/?tab=notas');
  return null;
end;
$$;
create trigger casa_act_note after insert on public.casa_notes
  for each row execute function public.casa_act_note();
