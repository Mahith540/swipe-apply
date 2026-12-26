// POST /functions/v1/delete-account  { confirm: "delete" }
// Deletes the signed-in student's account for good: their uploaded resumes, then the sign-in itself, which takes
// every row of theirs with it (profile, resumes, answers, drafts, swipes, applications: all "on delete cascade").
// Who to delete comes only from the caller's own token, never from the request body.

import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { json, oops, serve } from '../_shared/http.ts';

serve('delete-account', async ({ user, body }) => {
  if (body.confirm !== 'delete') return json({ error: 'Body must be { confirm: "delete" }' }, 400);

  // Removing a sign-in needs the project's own rights; everything below is limited to this one user's id.
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Files first: if this fails the account is still there and they can try again. The other way round would
  // leave resumes behind that nobody can reach.
  const bucket = admin.storage.from('resumes');
  for (let round = 0; round < 50; round++) {
    const { data: files, error } = await bucket.list(user.id, { limit: 100 });
    if (error) return oops('delete-account: list files', error);
    if (!files.length) break;
    const { error: rmErr } = await bucket.remove(files.map((f) => `${user.id}/${f.name}`));
    if (rmErr) return oops('delete-account: remove files', rmErr);
  }

  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) return oops('delete-account: user', error);
  return json({ deleted: true });
});
