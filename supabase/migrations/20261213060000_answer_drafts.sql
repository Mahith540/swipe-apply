-- Claude-written drafts for a form's open questions ("Why Razorpay?", "Tell us about a project…").
-- One row per user, job and question. The draft-answer function writes it (as the user) and reads it back, so
-- the same question for the same job is never paid for twice, and caps how many new drafts a user gets a day.
-- The student edits the draft in the app; what they keep is theirs (answers_bank), not this table.

create table answer_drafts (
  user_id uuid not null references auth.users on delete cascade,
  job_id uuid not null references jobs on delete cascade,
  question_key text not null,           -- questionKey(label), e.g. 'q:why do you want to work at razorpay'
  question text not null,
  draft text not null,
  model text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, job_id, question_key)
);

create index answer_drafts_user_day on answer_drafts (user_id, created_at);

alter table answer_drafts enable row level security;
create policy "own drafts" on answer_drafts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
