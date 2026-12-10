-- Refeições: biblioteca de pratos e plano de almoços e jantares (um registo por dia e refeição).
-- A mecânica (sugestões, planear a semana, sobras, lista de compras) está em src/lib/meals.ts.

create table public.casa_dishes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  emoji text not null default '🍽️',
  -- proteína principal, para equilibrar a semana
  kind text not null default 'outro' check (kind in ('peixe', 'carne', 'vegetariano', 'outro')),
  -- rápido ≤ 20 min, médio, demorado (fim de semana)
  effort text not null default 'medio' check (effort in ('rapido', 'medio', 'demorado')),
  -- quantas refeições rende (2 = sobram para a refeição seguinte)
  serves int not null default 1 check (serves between 1 and 4),
  -- precisa de alguma coisa na véspera (descongelar, demolhar, marinar)
  prep_ahead boolean not null default false,
  ingredients text[] not null default '{}',
  notes text,
  favorite boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.casa_meals (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  slot text not null check (slot in ('almoco', 'jantar')),
  -- casa: cozinha-se o prato; sobras: do prato indicado; fora / takeaway: não se cozinha
  status text not null default 'casa' check (status in ('casa', 'sobras', 'fora', 'takeaway')),
  dish_id uuid references public.casa_dishes (id) on delete set null,
  -- texto livre quando não há prato (ex.: "jantar em casa dos avós")
  title text,
  cook text check (cook in ('a', 'b')),
  note text,
  created_at timestamptz not null default now(),
  unique (day, slot)
);
create index casa_meals_day_idx on public.casa_meals (day);
create index casa_meals_dish_idx on public.casa_meals (dish_id);

alter table public.casa_dishes enable row level security;
alter table public.casa_meals enable row level security;
create policy "casa: membros tudo" on public.casa_dishes
  for all to authenticated
  using ((select public.casa_is_member())) with check ((select public.casa_is_member()));
create policy "casa: membros tudo" on public.casa_meals
  for all to authenticated
  using ((select public.casa_is_member())) with check ((select public.casa_is_member()));

-- o plano atualiza-se sozinho no outro telemóvel
alter publication supabase_realtime add table public.casa_dishes;
alter publication supabase_realtime add table public.casa_meals;

-- pratos de partida (editáveis e apagáveis na app)
insert into public.casa_dishes (name, emoji, kind, effort, serves, prep_ahead, ingredients) values
  ('Bacalhau à Brás', '🐟', 'peixe', 'medio', 1, true, '{bacalhau desfiado,batata palha,ovos,cebola,azeitonas,salsa}'),
  ('Salmão no forno com legumes', '🐟', 'peixe', 'medio', 1, false, '{salmão,curgete,pimento,cebola roxa,limão}'),
  ('Douradas grelhadas com batata cozida', '🐟', 'peixe', 'medio', 1, false, '{douradas,batatas,brócolos,limão}'),
  ('Filetes de pescada com arroz de tomate', '🐟', 'peixe', 'medio', 1, true, '{filetes de pescada,arroz,tomate,cebola,ovos,pão ralado}'),
  ('Massa com atum', '🍝', 'peixe', 'rapido', 1, false, '{massa,atum em lata,tomate pelado,cebola,milho}'),
  ('Polvo à lagareiro', '🐙', 'peixe', 'demorado', 1, true, '{polvo,batatas pequenas,alho,azeite}'),
  ('Frango assado no forno', '🍗', 'carne', 'demorado', 2, false, '{frango inteiro,batatas,limão,alho,ervas}'),
  ('Esparguete à bolonhesa', '🍝', 'carne', 'medio', 2, false, '{esparguete,carne picada,tomate pelado,cebola,cenoura,queijo ralado}'),
  ('Bifes de peru com arroz e salada', '🥩', 'carne', 'rapido', 1, false, '{bifes de peru,arroz,alface,tomate}'),
  ('Hambúrgueres caseiros', '🍔', 'carne', 'rapido', 1, false, '{hambúrgueres,pão de hambúrguer,alface,tomate,queijo}'),
  ('Carne de porco à alentejana', '🥩', 'carne', 'demorado', 1, true, '{carne de porco,amêijoas,batatas,alho,pimentão,coentros}'),
  ('Lasanha', '🫕', 'carne', 'demorado', 2, false, '{placas de lasanha,carne picada,tomate pelado,leite,farinha,queijo ralado}'),
  ('Arroz de frango', '🍗', 'carne', 'medio', 2, false, '{peitos de frango,arroz,cebola,cenoura,ervilhas}'),
  ('Strogonoff de frango', '🍗', 'carne', 'rapido', 1, false, '{peitos de frango,cogumelos,natas,cebola,arroz}'),
  ('Empadão de carne', '🥧', 'carne', 'demorado', 2, false, '{carne picada,batatas,leite,cebola,queijo ralado}'),
  ('Chili com carne', '🌶️', 'carne', 'medio', 2, false, '{carne picada,feijão vermelho,tomate pelado,cebola,pimento,arroz}'),
  ('Omelete com salada', '🍳', 'vegetariano', 'rapido', 1, false, '{ovos,queijo,cogumelos,alface,tomate}'),
  ('Caril de grão', '🍛', 'vegetariano', 'medio', 2, false, '{grão,leite de coco,caril,cebola,espinafres,arroz}'),
  ('Massa com pesto e legumes', '🍝', 'vegetariano', 'rapido', 1, false, '{massa,pesto,curgete,tomate cherry,queijo parmesão}'),
  ('Pizza caseira', '🍕', 'vegetariano', 'medio', 1, false, '{massa de pizza,molho de tomate,mozzarella,cogumelos,orégãos}'),
  ('Risotto de cogumelos', '🍄', 'vegetariano', 'medio', 1, false, '{arroz arbório,cogumelos,cebola,caldo de legumes,queijo parmesão}'),
  ('Quiche de legumes', '🥧', 'vegetariano', 'medio', 2, false, '{massa quebrada,ovos,natas,espinafres,queijo}'),
  ('Sopa de legumes e tostas', '🥣', 'vegetariano', 'rapido', 2, false, '{batata,cenoura,abóbora,cebola,pão de forma,queijo}');
