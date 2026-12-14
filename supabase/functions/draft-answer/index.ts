// POST /functions/v1/draft-answer  { job_id, question, fresh? }
// Drafts the signed-in student's answer to one open question on a job's application form ("Why Razorpay?",
// "Tell us about a project…") from their primary resume and the job post. Runs as the user (RLS),
// so it only ever reads their own resume. Drafts are kept in answer_drafts: asking again for the same job and
// question returns the saved draft unless `fresh` is set, and each user gets DAILY_LIMIT new drafts a day.
// Writer: Groq's free tier when the GROQ_API_KEY secret is set (GROQ_MODEL optionally picks the model), else
// Claude with ANTHROPIC_API_KEY.

import Anthropic from 'npm:@anthropic-ai/sdk@1';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { questionKey } from '../_shared/applyForm.ts';
import { DRAFT_MODEL, DRAFT_SYSTEM, draftPrompt, type DraftJob } from '../_shared/draft.ts';
import { DraftError, GROQ_MODELS, groqDraft } from '../_shared/groq.ts';
import type { ParsedResume } from '../_shared/parseResume.ts';

const DAILY_LIMIT = 40;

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
  const groqKey = Deno.env.get('GROQ_API_KEY');
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!groqKey && !apiKey) return json({ error: 'Drafting is not set up yet (no GROQ_API_KEY secret).' }, 503);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return json({ error: 'Not signed in' }, 401);

  let jobId: string, question: string, fresh: boolean;
  try {
    const body = await req.json();
    jobId = body.job_id;
    question = String(body.question ?? '').replace(/\s+/g, ' ').trim();
    fresh = body.fresh === true;
    if (typeof jobId !== 'string' || question.length < 3 || question.length > 1500) throw new Error();
  } catch {
    return json({ error: 'Body must be { job_id, question }' }, 400);
  }
  const key = questionKey(question);

  // Already drafted for this job and question: return it, free.
  if (!fresh) {
    const { data: saved } = await supabase.from('answer_drafts').select('draft').eq('job_id', jobId).eq('question_key', key).maybeSingle();
    if (saved) return json({ draft: saved.draft, cached: true });
  }

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await supabase.from('answer_drafts').select('job_id', { count: 'exact', head: true }).gte('created_at', since);
  if ((count ?? 0) >= DAILY_LIMIT) return json({ error: `That's ${DAILY_LIMIT} drafts in a day. Write this one yourself, or try again tomorrow.` }, 429);

  const [{ data: job }, { data: resume }] = await Promise.all([
    supabase.from('jobs').select('company_name, title, location, description').eq('id', jobId).maybeSingle(),
    supabase.from('resumes').select('parsed').eq('is_primary', true).maybeSingle(),
  ]);
  if (!job) return json({ error: 'Job not found' }, 404);
  const parsed = resume?.parsed as ParsedResume | null;
  if (!parsed) return json({ error: 'Upload your resume first: drafts are written from it.' }, 409);

  let draft: string;
  let model = DRAFT_MODEL;
  if (groqKey) {
    try {
      const custom = Deno.env.get('GROQ_MODEL');
      ({ text: draft, model } = await groqDraft(groqKey, DRAFT_SYSTEM, draftPrompt(job as DraftJob, parsed, question), {
        models: custom ? [custom, ...GROQ_MODELS] : GROQ_MODELS,
      }));
    } catch (e) {
      if (e instanceof DraftError && e.status === 429) return json({ error: 'Drafting is busy (free tier limit). Try again in a minute.' }, 429);
      if (e instanceof DraftError && e.status === 401) {
        console.error('draft-answer: bad GROQ_API_KEY');
        return json({ error: 'Drafting is not set up correctly.' }, 503);
      }
      console.error('draft-answer failed', e);
      return json({ error: 'Could not draft this one right now.' }, 502);
    }
    await save();
    return json({ draft, cached: false });
  }

  const client = new Anthropic({ apiKey });
  try {
    const msg = await client.beta.messages.create({
      model: DRAFT_MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      // If a safety check declines, the API retries on a fallback model inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: DRAFT_SYSTEM,
      messages: [{ role: 'user', content: draftPrompt(job as DraftJob, parsed, question) }],
    });
    if (msg.stop_reason === 'refusal') return json({ error: 'Could not draft this one. Write it yourself.' }, 422);
    draft = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
    if (!draft) throw new Error('empty draft');
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Drafting is busy. Try again in a minute.' }, 429);
    if (e instanceof Anthropic.AuthenticationError) {
      console.error('draft-answer: bad ANTHROPIC_API_KEY');
      return json({ error: 'Drafting is not set up correctly.' }, 503);
    }
    if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) {
      console.error('draft-answer: Anthropic account is out of credits');
      return json({ error: 'Drafting is paused: the Claude account behind SwipeApply is out of credits.' }, 503);
    }
    console.error('draft-answer failed', e);
    return json({ error: 'Could not draft this one right now.' }, 502);
  }

  await save();
  return json({ draft, cached: false });

  function save() {
    return supabase
      .from('answer_drafts')
      .upsert({ user_id: user!.id, job_id: jobId, question_key: key, question, draft, model, created_at: new Date().toISOString() });
  }
});
