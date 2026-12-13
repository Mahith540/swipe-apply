-- Server-side ranking.

-- What the scorer reads from each posting (skills required vs. bonus, PhD, sponsorship, track),
-- precomputed by the ingester with supabase/functions/_shared/match.ts → jobSignals().
alter table jobs add column signals jsonb;

-- The pool the `feed` function ranks: active, unswiped jobs at the user's levels and class year.
-- Light columns only; the description comes along just for rows the ingester hasn't processed yet.
create function feed_candidates(p_limit int default 1000)
returns table (
  id uuid,
  company_name text,
  title text,
  location text,
  remote boolean,
  grad_years int[],
  posted_at timestamptz,
  signals jsonb,
  description text
)
language sql stable security invoker set search_path = public as $$
  select j.id, j.company_name, j.title, j.location, j.remote, j.grad_years, j.posted_at, j.signals,
         case when j.signals is null then left(j.description, 20000) end
  from jobs j
  join profiles p on p.id = auth.uid()
  where j.is_active
    and j.level = any (p.job_levels)
    and (p.grad_year is null or cardinality(j.grad_years) = 0 or p.grad_year = any (j.grad_years))
    and not exists (select 1 from swipes s where s.user_id = auth.uid() and s.job_id = j.id)
  order by j.posted_at desc nulls last
  limit least(p_limit, 2000);
$$;
