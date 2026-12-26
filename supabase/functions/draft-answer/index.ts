// POST /functions/v1/draft-answer  { job_id, question, fresh? }
// Drafts the signed-in student's answer to one open question on a job's application form ("Why Razorpay?",
// "Tell us about a project…") from their primary resume and the job post. Runs as the user (RLS),
// so it only ever reads their own resume. Drafts are kept in answer_drafts: asking again for the same job and
// question returns the saved draft unless `fresh` is set, and each user gets a daily allowance of new
// drafts (claim_draft in the database: 40 a day, 15 a minute).
// Writer: Groq's free tier when the GROQ_API_KEY secret is set (GROQ_MODEL optionally picks the model), else
// Claude with ANTHROPIC_API_KEY.

import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { questionKey } from '../_shared/applyForm.ts';
import { DRAFT_MODEL, DRAFT_SYSTEM, draftPrompt, type DraftJob } from '../_shared/draft.ts';
import { DraftError, GROQ_MODELS, groqDraft } from '../_shared/groq.ts';
import { isUuid, json, oops, serve } from '../_shared/http.ts';
import type { ParsedResume } from '../_shared/parseResume.ts';

serve('draft-answer', async ({ supabase, user, body }) => {
  const groqKey = Deno.env.get('GROQ_API_KEY');
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!groqKey && !apiKey) return json({ error: 'Drafting is not set up yet (no GROQ_API_KEY secret).' }, 503);

  const jobId = body.job_id;
  const question = String(body.question ?? '').replace(/\s+/g, ' ').trim();
  const fresh = body.fresh === true;
  if (!isUuid(jobId) || question.length < 3 || question.length > 1500) return json({ error: 'Body must be { job_id, question }' }, 400);
  const key = questionKey(question);

  // Already drafted for this job and question: return it, free.
  if (!fresh) {
    const { data: saved } = await supabase.from('answer_drafts').select('draft').eq('job_id', jobId).eq('question_key', key).maybeSingle();
    if (saved) return json({ draft: saved.draft, cached: true });
  }

  const [{ data: job }, { data: resume }] = await Promise.all([
    supabase.from('jobs').select('company_name, title, location, description').eq('id', jobId).maybeSingle(),
    supabase.from('resumes').select('parsed').eq('is_primary', true).maybeSingle(),
  ]);
  if (!job) return json({ error: 'Job not found' }, 404);
  const parsed = resume?.parsed as ParsedResume | null;
  if (!parsed) return json({ error: 'Upload your resume first: drafts are written from it.' }, 409);

  // Counted in the database (claim_draft), where neither "another draft" nor deleting old ones resets it.
  const { data: allowance, error: aErr } = await supabase.rpc('claim_draft');
  if (aErr) return oops('draft-answer: allowance', aErr);
  if (allowance === 'day') return json({ error: "That's all the drafts for today. Write this one yourself, or try again tomorrow." }, 429);
  if (allowance !== 'ok') return json({ error: 'That was a lot of drafts at once. Try again in a minute.' }, 429);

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

  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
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

  async function save() {
    const { error } = await supabase
      .from('answer_drafts')
      .upsert({ user_id: user.id, job_id: jobId, question_key: key, question, draft, model, created_at: new Date().toISOString() });
    if (error) console.error('draft-answer: save', error); // they still get the draft they asked for
  }
});
