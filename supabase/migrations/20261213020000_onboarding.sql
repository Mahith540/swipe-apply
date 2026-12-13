-- Phase 1: onboarding.

alter table profiles
  add column onboarded_at timestamptz,
  add column work_authorization text
    check (work_authorization in ('citizen_or_pr', 'student_visa', 'other_visa', 'outside_us'));

-- Standard screening answers live in answers_bank (question_key → answer), e.g.
--   work_authorization  'citizen_or_pr' | 'student_visa' | 'other_visa' | 'outside_us'
--   needs_sponsorship   'yes' | 'no'
--   start_term          'Summer 2027'
-- The apply worker (Phase 2) answers forms from these, never from guesses.
