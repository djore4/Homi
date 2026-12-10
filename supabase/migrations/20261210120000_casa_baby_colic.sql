-- Bebé: cólicas (episódios de choro com início/fim, intensidade e o que ajudou).
-- Tal como o sono, uma cólica pode estar "a decorrer" (end_at a null) e os dois telemóveis veem o cronómetro.
alter table public.casa_baby_log drop constraint if exists casa_baby_log_kind_check;
alter table public.casa_baby_log add constraint casa_baby_log_kind_check
  check (kind in ('feed', 'bottle', 'pump', 'diaper', 'sleep', 'growth', 'temp', 'med', 'bath', 'colic', 'note'));
