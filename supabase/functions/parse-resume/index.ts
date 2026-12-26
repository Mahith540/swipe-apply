// POST /functions/v1/parse-resume  { resume_id }
// Reads the signed-in user's uploaded PDF, extracts its text and parses it with the
// free heuristic parser. Runs as the user (RLS applies), so nobody can parse another user's file.
// It stores the result on the resume row; the app shows it as a proof sheet and only the
// user's "Looks right" writes anything to their profile.

import { extractText, getDocumentProxy } from 'npm:unpdf@1.9.1';
import { isUuid, json, oops, serve } from '../_shared/http.ts';
import { parseResume, type ParsedResume } from '../_shared/parseResume.ts';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PAGES = 6;
/** Six dense pages are about 30,000 characters; more is a PDF made to be slow to read. */
const MAX_TEXT = 100_000;

serve('parse-resume', async ({ supabase, body }) => {
  const resumeId = body.resume_id;
  if (!isUuid(resumeId)) return json({ error: 'Body must be { resume_id }' }, 400);

  // RLS: this only returns the row if it belongs to the caller.
  const { data: resume, error: rErr } = await supabase
    .from('resumes')
    .select('id, storage_path, status, parsed')
    .eq('id', resumeId)
    .maybeSingle();
  if (rErr) return oops('parse-resume: row', rErr);
  if (!resume) return json({ error: 'Resume not found' }, 404);

  // Reading a proofed resume again (a better parser came out) keeps what the student corrected, and a failed
  // re-read leaves it as it was.
  const proofed = resume.status === 'confirmed' ? (resume.parsed as ParsedResume | null) : null;
  const fail = async (message: string, status = 422) => {
    if (!proofed) await supabase.from('resumes').update({ status: 'failed', error: message }).eq('id', resume.id);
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

    if (text.length > MAX_TEXT) return fail('That PDF has far more text than a resume. Try a shorter one.');

    const fresh = parseResume(text);
    const parsed = proofed ? { ...fresh, name: proofed.name, gradYear: proofed.gradYear, skills: proofed.skills } : fresh;
    const { error: uErr } = await supabase
      .from('resumes')
      .update({ text, parsed, status: proofed ? 'confirmed' : 'parsed', error: null, parsed_at: new Date().toISOString() })
      .eq('id', resume.id);
    if (uErr) return oops('parse-resume: save', uErr);

    return json({ resume_id: resume.id, parsed });
  } catch (e) {
    console.error('parse-resume failed', e);
    return fail('We could not read that PDF. Try exporting it again from Word or Google Docs.');
  }
});
