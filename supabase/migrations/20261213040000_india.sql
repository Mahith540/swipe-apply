-- India-first: SmartRecruiters and Kula boards, and work authorization as "countries you can work in".

alter type ats_kind add value if not exists 'smartrecruiters';
alter type ats_kind add value if not exists 'kula';

alter table profiles
  -- ISO country codes where the student can work without visa sponsorship, e.g. {IN}.
  add column work_countries text[] not null default '{}',
  -- Show jobs elsewhere (that would need a work visa)? null = didn't say.
  add column open_abroad boolean;

-- work_authorization / needs_sponsorship (US-specific) stay for old rows but onboarding no longer writes them.
comment on column profiles.work_authorization is 'Legacy (US-only). Use work_countries + open_abroad.';
comment on column profiles.needs_sponsorship is 'Legacy (US-only). Use work_countries + open_abroad.';
