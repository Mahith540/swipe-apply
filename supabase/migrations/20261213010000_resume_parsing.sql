-- Phase 1: resume upload + parsing.

alter table resumes
  add column file_name text,
  add column size_bytes int,
  add column status text not null default 'uploaded'
    check (status in ('uploaded', 'parsed', 'failed', 'confirmed')),
  add column text text,                 -- extracted plain text (source for tailoring in Phase 2)
  add column error text,
  add column parsed_at timestamptz,
  add column confirmed_at timestamptz;  -- the user reviewed the proof sheet

-- Only PDFs, at most 5 MB.
update storage.buckets
  set file_size_limit = 5 * 1024 * 1024,
      allowed_mime_types = array['application/pdf']
  where id = 'resumes';

-- Makes one resume the primary in a single statement (the unique index allows only one).
create function set_primary_resume(p_resume_id uuid) returns void
language sql security invoker set search_path = public as $$
  update resumes set is_primary = false where user_id = auth.uid() and is_primary and id <> p_resume_id;
  update resumes set is_primary = true where user_id = auth.uid() and id = p_resume_id;
$$;
