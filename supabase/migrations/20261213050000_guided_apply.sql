-- Guided apply: the student submits on the company's own form, then tells us how it went.
-- Users still can't write `applications` directly (workers own the auto-apply statuses); this function
-- allows only the moves a person can truthfully report about their own application.

create function report_application(p_app uuid, p_status app_status)
returns applications
language plpgsql security definer set search_path = public as $$
declare
  app applications;
begin
  select * into app from applications where id = p_app and user_id = auth.uid() for update;
  if not found then
    raise exception 'application not found' using errcode = 'P0002';
  end if;

  -- Allowed moves:
  --   queued / needs_user / failed  -> needs_user  (opened the guided flow)
  --   queued / needs_user / failed  -> applied     (submitted it themselves)
  --   applied / viewed / interview  -> interview | offer | rejected   (what happened next)
  --   interview / offer / rejected  -> applied     (undo a mis-tap)
  if not (
    (app.status in ('queued', 'needs_user', 'failed') and p_status in ('needs_user', 'applied'))
    or (app.status in ('applied', 'viewed', 'interview') and p_status in ('interview', 'offer', 'rejected'))
    or (app.status in ('interview', 'offer', 'rejected') and p_status = 'applied')
  ) then
    raise exception 'cannot move an application from % to %', app.status, p_status using errcode = '22023';
  end if;

  update applications set
    status = p_status,
    method = case when app.status in ('queued', 'needs_user', 'failed') then 'guided' else method end,
    submitted_at = case when p_status = 'applied' and submitted_at is null then now() else submitted_at end,
    error = null
  where id = p_app
  returning * into app;
  return app;
end $$;

revoke all on function report_application(uuid, app_status) from public;
grant execute on function report_application(uuid, app_status) to authenticated;
