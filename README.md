# Homi

App doméstica para duas pessoas: despesas partilhadas, conta corrente e listas.

## Funcionalidades (rascunho v0.1)

1. **Despesas** (página inicial: resumo do mês em cima, lista de despesas no fim) – anexas a fatura (PDF/foto, guardada no Supabase Storage) e preenches fornecedor, categoria, valor e data. Resumo mensal com total, variação vs. mês anterior, gastos por categoria e tendência de 6 meses.
   **Categorias** (tabela `casa_categories`): 9 de base (Casa, Contas, Supermercado, Restaurantes, Transportes, Saúde, Compras, Lazer, Outros). No formulário da despesa, *Nova* cria uma categoria com nome e emoji e *Gerir* muda nome/emoji ou apaga (o que lá estava passa para *Outros*, que não se apaga). Atualiza em tempo real nos dois dispositivos; a leitura de faturas com IA usa a lista atual.
2. **Conta corrente + Splitwise** – cada despesa tem pagador e divisão (por defeito 50/50); o saldo "quem deve quanto a quem" é calculado na app e a despesa pode ser lançada no Splitwise via API.
   **Despesas fixas** (`/despesas/fixas/`): modelos mensais (renda, internet…) lançados automaticamente no dia 1 pela função `casa_launch_recurring()`, chamada todos os dias pelo pg_cron (`casa-recurring-daily`) e quando a app abre; recupera meses em falta e nunca lança duas vezes o mesmo mês.
   Uma despesa também pode ser paga pela **conta conjunta**: entra no total, nas categorias e na tendência, mas não na conta corrente. A lista de despesas filtra por *Todas / Entre nós / Conta conjunta*.
3. **Investimentos** (todos os membros) – PPR (entregas com unidades + cotação, partilhado com a tabela `am_ppr` do Asset Manager) e carteira Trading 212. Tudo passa pela edge function `casa-invest` (`supabase/functions/`), que valida o login e se o email está em `casa_members`; as chaves da T212 ficam nos secrets do Supabase.
   **Diário de bordo** (`/investimentos/diario/`): para cada ação/ETF da T212 e cada PPR, o resultado dia a dia desde a primeira compra da posição atual — curva do acumulado, melhor/pior dia, pico/fundo, execuções, preço médio, mapa de calor dos dias e uma cronologia com o comentário de cada dia, a comparação com o índice (S&P 500, Euro Stoxx 50 ou FTSE 100 conforme a moeda), o gráfico intradiário dos últimos 5 dias e as operações. Filtros *Todos / Operações / Marcos*. Os dados vêm da ação `journal` da `casa-invest`; o cálculo está em `src/lib/journal.ts` (valores em moeda estrangeira ao câmbio de hoje, sem o efeito do câmbio). Os PPR usam as cotações e as entregas registadas.
5. **Contratos** (dentro do separador Despesas: *Despesas do mês / Contratos e fixas* em cima; `/contratos/`) – contratos e fidelizações com data de fim, renovação automática e pré-aviso; a app calcula a data limite para cancelar/negociar, compara o preço contratado com as faturas do mesmo NIF e mostra os compromissos mensais. As despesas fixas vivem aqui também.
7. **Agenda** (separador próprio, `/agenda/`) – calendário partilhado da família (tabela `casa_events`): férias, saúde, escola, festas e aniversários, trabalho, casa. Cada tipo tem a sua cor e o mês mostra-se cromaticamente: a cor de fundo do dia escurece com o número de eventos e os eventos de vários dias (férias) são barras contínuas. Cada evento é para a família, para um dos pais, para um dos filhos ou para os dois filhos (filtro por pessoa em cima; os filhos, com nome e cor, estão na tabela `casa_kids`, ver a migração), pode ter hora, local, notas e repetir-se (semanal, mensal, anual; expandido na app). Ao lado, *Próximos* (90 dias, agrupados por Hoje / Amanhã / Esta semana / mês, com contagem decrescente; eventos que se repetem só na próxima vez), feriados nacionais com aviso de pontes, os prazos para cancelar contratos e *o ano em vista* (dias ocupados por mês, por cor). Tempo real; evento novo aparece no sino da outra pessoa; eventos de hoje e amanhã aparecem como lembrete no sino.
8. **Bebé** (separador próprio, `/bebe/`) – registo do recém-nascido (tabela `casa_baby_log`, um filho de `casa_kids`; por defeito o que nasceu mais recentemente). **Mamadas** com cronómetro partilhado pelos dois telemóveis (esquerda/direita, pausa, troca de mama, sugestão da mama seguinte) e, no fim, **dor da mãe 0–10**, onde dói, pega e sinais na mama (fissura, ingurgitamento, vermelhidão, nódulo, febre), com alerta de possível mastite. **Fraldas** (xixi/cocó, cor, consistência, quantidade; alerta para cores de risco), **biberões**, **extrações**, **sono**, **peso e medidas** (curva e ganho por dia/semana), **temperatura** (alerta de febre < 3 meses), **medicamentos** (atalho diário da vitamina D), **banhos** (imersão/esponja, cabeça, temperatura da água com alerta fora de 36–37 °C; atalho e "último banho" no ecrã principal), **cólicas** (cronómetro partilhado como o sono — *Cólica* / *Acalmou* — e no fim intensidade e o que ajudou; cartão dos 7 dias com o que tem resultado, a hora a que costumam começar e aviso da regra dos 3 h) e notas.
   **Resumo do dia / da semana / do mês** (botão *📊 Resumo*, abre no dia; `?resumo=dia|semana|mes&p=…`): o dia mostra totais com as referências (8–12 alimentações, ≥6 molhadas), primeira/última alimentação, maior intervalo entre alimentações (a contar com a véspera) e uma linha das 24 h com mamadas, fraldas, sono e cólicas; o dia anterior só serve de comparação quando o dia já acabou. Semana e mês: médias por dia comparadas com o período anterior, alimentação, cólicas, peso (ganho com a pesagem anterior ao período), banhos, temperatura, medicamentos e notas; *Partilhar / copiar* gera texto para enviar (ex.: pediatra). Automático: à segunda-feira o sino traz o resumo da semana que acabou e nos primeiros 10 dias do mês o do mês anterior (só se houver registos; cálculo em `src/lib/babySummary.ts`). Resumo das últimas 24 h com as referências habituais (8–12 mamadas, ≥6 fraldas molhadas a partir do 5.º dia), últimos 7 dias, mapa da dor e cronologia editável. A data de nascimento fica em `casa_kids.birth_date` e define a idade mostrada; filhos com 3 anos ou mais não aparecem no separador (`isBaby` em `src/lib/baby.ts`). Tempo real.
9. **Refeições** (separador próprio, `/refeicoes/`) – plano semanal de almoços e jantares (tabelas `casa_meals`, um registo por dia e refeição, e `casa_dishes`, a biblioteca de pratos, com 23 pratos de partida). Cada refeição é *em casa* (um prato, quem cozinha), *sobras*, *fora* ou *takeaway*. A mecânica está em `src/lib/meals.ts`:
   - **Sugestões** para cada refeição, por pontuação: não repetir na semana, há quanto tempo não comem, equilíbrio (peixe 2–3×, carne no máximo 4×, um vegetariano), não repetir a proteína da refeição anterior, pratos rápidos quando a agenda tem compromissos à hora (11h30–14h30 ou 17h–21h30), demorados ao fim de semana, favoritos; pratos que precisam de véspera não servem para hoje.
   - **✨ Planear por mim**: preenche as refeições vazias a partir de hoje (almoços todos os dias / só fim de semana / não; jantares sim/não, guardado no dispositivo), com proposta revista antes de aplicar e *Outra proposta*. Pratos que rendem 2 deixam **sobras** na refeição seguinte (também ao escolher à mão).
   - **🛒 Compras**: os ingredientes dos pratos planeados até domingo (sem as sobras), sem repetidos, para uma lista das Listas (por defeito a de supermercado/compras); o que já está na lista não se repete e o básico da despensa (sal, azeite, alho…) vem desmarcado.
   - **Pratos**: proteína, tempo, quantas refeições rende, véspera (descongelar/demolhar/marinar), ingredientes, favorito, última vez que se comeu.
   - **Sino**: na véspera de um prato que precisa de preparação; a partir das 16h se não há jantar decidido; de sexta a domingo se a semana seguinte tem menos de 3 jantares (estes dois só para quem usa o plano). Tempo real nos dois telemóveis.
6. **Avisos** – sino no topo com prazos de contratos (30 e 7 dias antes, prazo ultrapassado, fidelização terminada), aumentos de fatura ≥5% e despesas fixas lançadas no mês. Quem já viu fica em `casa_notice_dismissed` (por pessoa, sincroniza entre dispositivos).
   **Atividade da outra pessoa**: despesas lançadas/alteradas/apagadas, acertos de contas, listas criadas/apagadas, itens acrescentados (agrupados por lista), contratos e despesas fixas novos aparecem no sino da outra pessoa, em tempo real (Supabase Realtime) e com um toast se a app estiver aberta. É gerado por triggers na base de dados (`casa_activity`), por isso não depende do ecrã usado. Não geram aviso: o lançamento automático das despesas fixas (já tem aviso próprio) e marcar itens como feitos.
4. **Listas e notas** (separador próprio, com *Listas / Notas* em cima) – criar, editar e apagar listas (supermercado, Natal, pendentes…) com itens que se marcam/editam/removem. Colar várias linhas cria vários itens.
   **Notas** (`/listas/?tab=notas`): parede de post-its partilhada para recados e escrita temporária (tabela `casa_notes`). Formatação mínima em markdown com barra de botões: **negrito**, *itálico*, ~~riscado~~, `# título`, `- lista`, `1. lista` e `[ ]` caixas que se marcam diretamente na parede; links ficam clicáveis. Cada nota tem cor, pode ser fixada no topo e pode apagar-se sozinha (hoje, 3 dias, 1 semana: a app apaga as expiradas ao abrir). Atualiza em tempo real e uma nota nova aparece no sino da outra pessoa.

## Correr localmente

```bash
npm install
# .env.local com NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npm run dev                  # http://localhost:3000
```

## Base de dados (Supabase)

Tudo vive em tabelas `casa_*` e no bucket privado `casa-invoices` (migração em `supabase/migrations/`). Não há triggers em `auth.users`.

**Quem tem acesso:** só os emails listados em `casa_members` (máx. 2, lugares `a` e `b`). Qualquer outro utilizador autenticado do projeto vê 0 linhas e não consegue escrever (RLS). Para configurar, no SQL editor:

```sql
insert into public.casa_members (email, slot, name) values
  ('o-teu-email@exemplo.com', 'a', 'João'),
  ('email-da-parceira@exemplo.com', 'b', 'Nome');   -- emails em minúsculas
```

Cada pessoa precisa de uma conta em *Authentication → Users* (email + palavra-passe, "Auto Confirm User" ligado). Contas que já existam no projeto servem.

## Deploy (GitHub Pages)

Site 100% estático (`output: 'export'`): tudo corre no browser com `supabase-js`; a segurança dos dados é a RLS. Cada push ao `main` publica via `.github/workflows/pages.yml` em `https://<user>.github.io/<repo>/`.

Uma vez: *Settings → Pages → Build and deployment → Source: **GitHub Actions***.

**Migrações automáticas.** Antes de publicar a app, o workflow corre `scripts/migrate.sh`, que aplica as migrações de `supabase/migrations/` que ainda não estão na base de dados. Se uma falhar, é desfeita e a app não é publicada. Não usa `supabase db push` porque o projeto Supabase é partilhado com outra app; a Homi guarda o seu registo em `casa_admin.migrations` (ficheiro + sha256). Regras: uma migração aplicada nunca se edita (o deploy falha), cria-se uma nova com data mais recente. Nos PRs, `migrations-check.yml` diz o que vai ser aplicado.

Uma vez: *Settings → Secrets and variables → Actions → New repository secret* `SUPABASE_DB_URL` com a ligação do Supabase (*Connect → Session pooler*, com a palavra-passe da base de dados). Tem de ser o pooler: os runners do GitHub não chegam ao endereço direto (só IPv6). Sem este segredo o deploy continua, mas as migrações ficam por aplicar (aviso amarelo no Actions).

A chave publicável e o URL do Supabase estão no workflow (são públicos por desenho). Rotas dinâmicas usam query string (`/listas/ver/?id=…`, `/despesas/editar/?id=…`).

## Estado

A leitura automática de faturas (Claude) foi removida ao passar para site estático: precisaria de um servidor para guardar a chave. Splitwise foi substituído: o saldo é calculado na app a partir das despesas (pagador + divisão) e dos acertos. Ainda não testado contra uma base real; sem testes automáticos, sem despesas recorrentes, sem importação do histórico do Splitwise.
