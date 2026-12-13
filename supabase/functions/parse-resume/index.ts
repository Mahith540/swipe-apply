// POST /functions/v1/parse-resume  { resume_id }
// Reads the signed-in user's uploaded PDF, extracts its text and parses it with the
// free heuristic parser. Runs as the user (RLS applies), so nobody can parse another user's file.
// It stores the result on the resume row; the app shows it as a proof sheet and only the
// user's "Looks right" writes anything to their profile.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { extractText, getDocumentProxy } from 'npm:unpdf@1';
import { parseResume } from '../_shared/parseResume.ts';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PAGES = 6;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Not signed in' }, 401);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return json({ error: 'Not signed in' }, 401);

  let resumeId: string;
  try {
    resumeId = (await req.json()).resume_id;
    if (typeof resumeId !== 'string') throw new Error();
  } catch {
    return json({ error: 'Body must be { resume_id }' }, 400);
  }

  // RLS: this only returns the row if it belongs to the caller.
  const { data: resume, error: rErr } = await supabase
    .from('resumes')
    .select('id, storage_path')
    .eq('id', resumeId)
    .maybeSingle();
  if (rErr) return json({ error: rErr.message }, 500);
  if (!resume) return json({ error: 'Resume not found' }, 404);

  const fail = async (message: string, status = 422) => {
    await supabase.from('resumes').update({ status: 'failed', error: message }).eq('id', resume.id);
    return json({ error: message }, status);
  };

  try {
    const { data: file, error: dErr } = await supabase.storage.from('resumes').download(resume.storage_path);
    if (dErr || !file) return fail('Could not read the uploaded file.', 500);
    if (file.size > MAX_BYTES) return fail('That PDF is over 5 MB.');

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') return fail('That file is not a PDF.');

    const pdf = await getDocumentProxy(bytes);
    if (pdf.numPages > MAX_PAGES) return fail(`Resumes over ${MAX_PAGES} pages are not supported.`);
    const { text } = await extractText(pdf, { mergePages: true });

    const parsed = parseResume(text);
    const { error: uErr } = await supabase
      .from('resumes')
      .update({ text, parsed, status: 'parsed', error: null, parsed_at: new Date().toISOString() })
      .eq('id', resume.id);
    if (uErr) return json({ error: uErr.message }, 500);

    return json({ resume_id: resume.id, parsed });
  } catch (e) {
    console.error('parse-resume failed', e);
    return fail('We could not read that PDF. Try exporting it again from Word or Google Docs.');
  }
});
