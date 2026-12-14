-- Streams the student wants ("backend", "data", …, or "resume" = match my resume). Empty = no preference:
-- existing students see the same deck as before until they pick.
alter table profiles add column streams text[] not null default '{}';
