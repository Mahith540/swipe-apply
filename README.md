# SwipeApply

Swipe right on internships and new-grad roles; we tailor your resume and apply.
Built for Indian students first (fresher roles, Indian cities, ₹ stipends and LPA), open to anyone.
One Expo codebase for iOS, Android and web, on a $0 stack.

```
apps/mobile          Expo (React Native) app: Expo Router, Reanimated, Gesture Handler, Supabase
services/ingester    Pulls student / new-grad postings from Greenhouse, Lever, Ashby, SmartRecruiters, Kula and Workday boards
supabase/migrations  Postgres schema, RLS, triggers, feed RPC, storage bucket
```

## Run the app (demo mode, no backend)

```bash
cd apps/mobile
npm install
npx expo start          # press w for web, or scan the QR code with Expo Go
```

With no Supabase keys the app runs in **demo mode**: 6 sample jobs and no sign-in, and swipes are kept in memory.

### Let a friend try it (Expo Go, free)

```bash
npx expo start --tunnel   # prints an exps://….on.expo.app link reachable from anywhere
```

Your friend installs Expo Go from the App Store, opens that link (or pastes it into Expo Go → Enter URL manually) and
signs in with their own email: the first code creates their account. It works while this server runs on your Mac.

### Share without your Mac (EAS Update)

The app is published to Expo's servers (project `@appswipe/swipe-apply`, branch and channel `production`), so friends
can open it in Expo Go any time:

```
exp://u.expo.dev/9634e943-dbe3-4124-8271-ea71b4604a32?channel-name=production
```

Expo Go only opens a project for its owner or members of the owning organization (since May 2026). So each friend
makes a free Expo account, signs in to Expo Go with it, and is invited on expo.dev (appswipe → Settings → Members,
role Viewer). The Wi-Fi "development servers" entry in Expo Go stays tied to the account running the dev server, so
friends use the link above. Signing in to SwipeApply itself is separate: any email gets its own account.

After changing the app, publish again and everyone gets it the next time they open it:

```bash
npm run publish -- "what changed"
```

(`publish` sends it to iPhone and Android, including the APK below; `publish:ios` to iPhone only.)

### Android APK (no Expo Go, no store)

`eas.json` has an `apk` profile: a standalone Android app anyone can install from a link, on the `production`
update channel, so it picks up every `npm run publish` like Expo Go does. Rebuild only when native code or the SDK
changes:

```bash
npx eas-cli build --platform android --profile apk
```

The download link is on the build page (expo.dev → appswipe → swipe-apply → Builds). On the phone: open the link,
allow installs from the browser when Android asks, install, sign in with any email. The signing key lives on EAS;
keep using it, including for Google Play later.

To share it, attach the APK to a GitHub release (`SwipeApply.apk`), so this link always gets the newest one:
https://github.com/Mahith540/swipe-apply/releases/latest/download/SwipeApply.apk

`runtimeVersion` follows the SDK (`exposdk:58.0.0`), which is what Expo Go for that SDK loads. The public Supabase URL and
anon key are EAS environment variables (`production`), since a published bundle doesn't read the local `.env`.

## Connect Supabase (free tier)

1. Create a project at supabase.com (free plan). Note that free projects pause after 7 days without activity.
2. SQL editor → paste and run every file in `supabase/migrations/`, in order
   (or `npx supabase link && npx supabase db push`).
3. Authentication → Providers → Email: enable it. Authentication → Emails → Templates: paste
   `supabase/templates/sign-in-code.html` into **both "Confirm sign up" and "Magic link"** (subject
   `{{ .Token }} is your SwipeApply code`). New users get "Confirm sign up", returning users "Magic link"; if only
   one has the code, the other sends a link instead. The app signs in with the 8-digit code, no password.
   Authentication → URL Configuration: set Site URL to a real page (not the default localhost).
4. App keys: `cp apps/mobile/.env.example apps/mobile/.env` and fill in the URL and the **anon** key.
5. Ingester keys: `cp services/ingester/.env.example services/ingester/.env` and fill in the URL and the **service-role** key
   (server only: never ship it in the app).
6. Deploy the resume parser (free tier includes Edge Functions):
   `npx supabase functions deploy parse-resume feed draft-answer delete-account`

## Resume parsing

`supabase/functions/parse-resume` downloads the user's PDF from their private storage folder,
extracts the text with [unpdf](https://github.com/unjs/unpdf), and parses it with
`supabase/functions/_shared/parseResume.ts`: a heuristic parser with no AI, so it costs nothing
and needs no API key. It runs as the signed-in user, so row-level security applies.

The app shows the result as a **proof sheet**. Nothing reaches the profile until the user checks
it and taps "Looks right"; then name, class year and skills are copied to `profiles`.
The parser only reads what's on the page: it never adds skills or experience.

## Onboarding

First run (and **Edit setup** on the You tab) walks through: a real tutorial card you swipe right to begin,
internships / new grad + class year, cities (Indian cities first) + remote, the countries you can work in
without a visa (India preselected) and whether to show jobs abroad, the resume proof, and a summary ticket.
The tabs redirect to `/onboarding` until `profiles.onboarded_at` is set.

Work countries are stored on the profile (`work_countries`, `open_abroad`) and in `answers_bank`, so the apply
worker can answer "Are you authorized to work in …?" for any country from exactly what the student picked.
They also feed the fit score: a job in a country you can't work in says "In the US: needs a work visa"
(−14), "…and won't sponsor visas" (−30) or, if you chose home only, "you'd need a work visa" (−45).
`jobCountries()` reads the country from messy locations ("Onsite in Bangalore", "Chennai, TN, India",
"Indianapolis, IN"). The old US-only `work_authorization` / `needs_sponsorship` columns are kept for old rows.

## Fit score

`supabase/functions/_shared/match.ts` scores every job against the proofed resume (0–99) and says why:
required skills you have, skills the posting names that aren't on your resume, nice-to-haves, class year,
PhD-only roles, and non-engineering tracks. Skills on "preferred / nice to have / a plus" lines are never
counted as missing. Postings that name only one or two skills are pulled toward neutral, so one lucky
match can't produce a near-perfect score.

`skills.ts` (one dictionary shared by the parser, the scorer and the app) only accepts everyday-word
skills in prose in their exact tech spelling: "React" counts, "react quickly" doesn't.

The app imports these files directly (see `apps/mobile/metro.config.js`), so the phone and the server
score with the same code.

## Ranking

The `feed` edge function builds the deck on the server:

1. `feed_candidates()` returns up to 1,000 active, unswiped jobs at the user's levels and class year (newest first).
2. `rank.ts` scores each against the profile and primary resume, adds a freshness bonus (+5 if posted in the
   last 3 days, +3 within 2 weeks, −4 after 45 days), and takes 6 points off each repeat card from a company
   already in the pile, so one big employer can't fill the deck.
3. It returns the top 30 in order. Ranking 1,000 jobs takes about 4 ms.

The ingester stores what it reads from each posting in `jobs.signals`, so ranking is set math, not regex.
Rows without signals (or with an older `SIGNALS_VERSION`) are read on the fly; re-run `npm run ingest` to
backfill them. If the function is unreachable, the app falls back to `get_feed()` and sorts on the device.

```bash
npx supabase functions deploy feed
node --test supabase/functions/_shared/*.test.ts services/ingester/test/*.test.ts apps/mobile/test/*.test.mjs
(cd supabase/tests && npm install && npm test)   # the database rules, in a throwaway Postgres
```

## Guided apply

Swiping right queues an application; nothing is sent automatically yet. Tapping it in the Ledger opens
`/apply/[id]`, one page with three steps:

1. **Tailored resume** (`_shared/tailor.ts`): the student's own resume re-ordered for this job. The skills it asks
   for come first and are set in bold, the most relevant projects lead, and inside each entry the bullets that
   prove those skills move up. Job order stays chronological. A test checks that every output line is an input
   line, so nothing is ever added, reworded or dropped. Skills the job wants that aren't on the resume are shown to
   the student and never added. **Save tailored PDF** renders an A4, single-column, ATS-friendly page with `expo-print`
   and opens the share sheet (on web, the browser's print dialog has "Save as PDF").
2. **Answer sheet** (`_shared/answers.ts`): name, contact, links, college, degree, CGPA, graduation year, work
   authorization and sponsorship *for the job's country*, relocation, start date, notice period, expected stipend
   or CTC, and a short "Why {company}?" draft built only from resume facts. Each answer has a copy button.
   Unknown answers stay blank ("add this") instead of being guessed. What the student types is saved to `answers_bank`
   and reused on every form.
3. **Their form**: opens the company's own application page in the in-app browser, then asks "Did you submit it?".
   Later, "Got an interview / offer / heard no" keeps the Ledger accurate.

Students still can't write `applications` directly. `report_application()` only allows the moves a person can
truthfully report on their own application: opened the form (`needs_user`), sent it (`applied`), then
interview, offer or rejected (and back to applied, to undo a mis-tap).

### The form, filled in: Greenhouse, Lever, Ashby (Phase 2b, 2c)

These forms load reCAPTCHA or hCaptcha, so a server robot can't (and shouldn't) submit them. Instead the app
fills the real form on the student's phone and the student taps the form's own **Submit**. All three share one
question shape and one planner (`_shared/applyForm.ts`, `_shared/forms.ts`); Greenhouse is described first:

1. `_shared/greenhouse.ts` reads the job's own questions from the public Job Board API
   (`boards-api.greenhouse.io/v1/boards/{board}/jobs/{id}?questions=true`) and `planFill()` decides each answer
   from the resume, setup and `answers_bank`. Dropdowns only ever get one of the form's own options.
   Consent questions (privacy, NDA, background verification) are never answered for them, and neither are
   voluntary questions (gender, pronouns, EEO).
2. Step 2 of the apply screen becomes the list of *their* questions with what goes in each. Required answers we
   don't know get an input right there, saved under the question (`q:…`) so the same question elsewhere fills itself.
3. **Open the form, filled in** (iOS/Android) opens Greenhouse's form-only page
   (`job-boards.greenhouse.io/embed/job_app?for={board}&token={id}`; the plain job page redirects to the company's
   own careers site for many boards) in a `react-native-webview` sheet and injects `_shared/greenhouseFill.ts`.
   It waits for the form to hydrate, types the answers, picks dropdown options (react-select) and checkbox
   options, sets the +91 country code and the location, and attaches the tailored resume PDF (waiting for
   Greenhouse's upload fields, then checking the file shows as attached).
   It reports what it filled and never touches Submit. When the thank-you page appears the app logs the
   application as sent. On web, where a page can't fill another site, the normal guided flow is used.

**Lever** (`_shared/lever.ts`): no questions API, but the apply page (`jobs.lever.co/{board}/{id}/apply`) is
server-rendered HTML. Standard fields are plain inputs (`name`, `email`, `org`, `urls[LinkedIn]`…), and each block
of custom questions carries its definition as JSON in a hidden `cards[{id}][baseTemplate]` input; its fields are
`cards[{id}][field{n}]`. The page script attaches the resume first (Lever reads it and fills untouched fields),
waits for that, then types our answers over its guesses, ticks radios / checkboxes, picks dropdowns and the
location through Lever's own picker. hCaptcha stays the student's.

**Ashby** (`_shared/ashby.ts`): the form is a React app built from Ashby's public job-board GraphQL
(`jobs.ashbyhq.com/api/non-user-graphql`, `ApiJobPosting`), which gives the fields; on the page each input's id
is the field's `path`, inside `[data-field-path]`. Yes/No questions are buttons, single choices and location are
type-ahead boxes, multi choices are checkboxes. Ashby's own "Autofill from resume" box is never used.

Demographic questions are never answered or remembered, even when a form makes one required (Meesho's
Lever form does): the student answers those on the form each time.

### The form, filled in on their page: Kula, SmartRecruiters

Some sites only show the form after the job post's own **Apply** button (Kula opens `/apply/`, SmartRecruiters
its one-click page), and there's no public form description to read ahead. For these, **Apply in the app,
filled in** opens the job post in the in-app browser with `PAGE_SCAN_SCRIPT` (`_shared/pageFill.ts`). The
student taps the site's Apply; when a page shows an application form (a few fields, one of them an email box or
a file upload), the script reads each field's label and sends them to the app. `pageQuestions()` turns them into
the usual questions (education and work-history blocks are left to the site's own resume autofill),
`planAnswers()` answers them, open questions get a written draft, and `pageFillCall()` types the answers in and
attaches the tailored PDF. Phone boxes with their own +91 picker get the 10-digit number. As everywhere, it never
taps Apply or Submit, never touches a captcha, and leaves consent and demographic questions alone. Workday stays
manual: its form needs an account first.

### Open questions, drafted for each job

"What excites you about Fam?", "Tell us about a project you're proud of": the `draft-answer` function writes a
draft from the student's own resume and the job post (`_shared/draft.ts`), saved in `answer_drafts` and capped at
40 a day per student. The student reads and edits it before anything is filled in.

- Writer: Groq's free tier when the `GROQ_API_KEY` secret is set (`_shared/groq.ts` tries several models in turn,
  since free limits are per model; `GROQ_MODEL` puts one first), otherwise Claude with `ANTHROPIC_API_KEY`.
- Current CTC, and years of experience as a range ("1-4"), come from the resume; expected CTC and relocation are
  asked once and remembered.

```bash
npx supabase secrets set GROQ_API_KEY=...   # or Dashboard → Edge Functions → Secrets
npx supabase functions deploy draft-answer
```

## Security

- **Who can read what:** every table has row level security; students reach only their own rows, signed-out
  visitors reach nothing. `supabase/tests/rls.test.mjs` runs all migrations and then tries to break the rules.
- **In-app forms:** the form is a real browser, so any page could load in it. Answers and the resume go only into
  the known form hosts and the job's own site; anywhere else the app names the site and asks first
  (`_shared/fillGuard.ts`). Pages can't open other apps, and what they send back is checked.
- **Sign-in session:** in the iOS Keychain / Android Keystore (`lib/sessionStore.ts`), not plain storage. An APK
  built before this keeps the old storage until it is replaced with a new build.
- **AI drafts:** resume text goes to the AI provider without name, phone or email. Job posts are treated as
  untrusted text. The daily allowance is counted in the database (`claim_draft`), not from rows students can edit.
- **Leaving:** You → delete my account removes files, rows and the sign-in (`delete-account`). A replaced resume
  is deleted too.
- **Secrets:** the service key lives only in GitHub Actions secrets, the ingester's `.env` and Supabase itself.
  Actions are pinned to commits, and `.github/workflows/checks.yml` runs every test without any secret.

After changing the database, deploy in this order: `db push`, then the functions, then publish the app.

## Streams

Setup asks what the student wants to work on: Backend, Frontend, Full-stack, Mobile, Data & Analytics, AI / ML,
DevOps & Cloud, QA & Testing, Security, or non-tech streams; or **Match my resume**, which reads streams from their
skills. `_shared/streams.ts` sorts each job into streams by its title (a plain "SDE I" fits any tech stream), and the
deck leaves out jobs clearly in other streams (`rank.ts`). Picking none shows everything.

## Ingest jobs

```bash
cd services/ingester
npm install
npm run ingest:dry      # fetch and classify, print a summary, write nothing
npm run ingest          # upsert into Supabase, and mark taken-down postings inactive
```

Only postings located in India are kept (`INGEST_COUNTRIES`, comma-separated ISO codes, default `IN`): a city,
state or "Remote - India" in the location, or in the title when the location names no place. Plain "Remote" is
skipped, since on global boards it usually means US-only. Postings no longer kept are marked inactive.

Add companies to `services/ingester/companies.json` (`ats` + `board_token`, the slug in the
company's careers URL, e.g. `boards.greenhouse.io/<token>`, `jobs.lever.co/<token>`,
`jobs.ashbyhq.com/<token>`, `jobs.smartrecruiters.com/<token>`, `careers.kula.ai/<token>`). For a big global SmartRecruiters board, add
`"country": "in"` to keep only Indian postings.

**Workday** boards use `"ats": "workday"` and `"board_token": "<tenant>.wdN/<site>"`, from
`<tenant>.wdN.myworkdayjobs.com/<site>`, always with `"country": "in"`. The reader is deliberately slow: 2 s between
requests, at most 40 job pages per site (intern and graduate titles first), and on "Too Many Requests" it waits
1 then 2 minutes and skips the site for the day. Many Workday sites (NVIDIA, Walmart, Dell, HPE, Carrier, Labcorp)
refuse automated readers outright, so only Salesforce is listed; don't add a site that refuses, and never work around it.

The classifier knows Indian wording: "SDE 1", "Associate SDE", "Graduate Engineer Trainee", "freshers welcome",
"0–2 years", "2026 batch", "2025/2026 passouts". Pay is shown as people say it: `₹18–24 LPA`, `₹50k/mo`.

Kula is an Indian ATS (Cashfree, slice, ACKO, MoEngage, CleverTap, Plum…) with no public API; its public careers
pages embed the job list in the Next.js page data, which `parseKulaPage()` reads. We never call its `/api/`
(disallowed in its robots.txt).

Dry run (13 Dec 2026): 73 boards (45 Indian or India-hiring) → 512 postings, 56 of them in India.

**Sources checked and skipped:** Keka and Darwinbox (many Indian startups use them) have no public feed: their
pages load jobs through private calls and ask not to be indexed. Workable's public widget returned no jobs for the
Indian companies tried. Freshteam's widget feed works but none of the companies tried had openings. Internshala,
Unstop and Naukri have no open feeds, so using them needs a partnership. Fresher hiring also peaks in campus
season (Jul–Oct), so expect the India pool to grow then.

Schedule it for free with a GitHub Actions cron or a crontab on the Oracle Always Free VM.

## How data flows

- `jobs` is filled by the ingester. Signed-in users can read it; only the service role writes to it.
- The app's deck calls the `feed` function, which ranks `feed_candidates()` (see Ranking). `get_feed()` is the fallback.
- Resumes go to the private `resumes` bucket under `<user_id>/`. `parse-resume` fills `resumes.text` and
  `resumes.parsed`; the proof sheet sets `status = 'confirmed'` and updates the profile.
- Swiping writes to `swipes`. A trigger turns a right swipe into an `applications` row with status `queued`.
- Today the student sends each one through guided apply and reports it with `report_application()`. Later, workers
  will pick up `queued` applications for auto-submit and set statuses themselves; users can't write the table directly.

## Roadmap

- [x] **Phase 0**: schema and RLS, ingester (Greenhouse / Lever / Ashby), email-code sign-in, swipe deck,
      saved jobs, tracker, profile, demo mode
- [x] **Phase 0.5**: "Riso Press" redesign (poster cards, stamp/post swipe physics, custom tab bar)
- [x] **Phase 1**: ~~resume upload and parsing~~, ~~match score with reasons~~, ~~onboarding + answers bank~~, ~~server-side ranking~~ (done)
- [x] **Phase 1.5**: India-first: Indian boards + SmartRecruiters, fresher/batch classifier, Indian cities, work countries, ₹ pay, Indian resume formats
- [x] **Phase 1.6**: more Indian sources: Kula boards, 19 more Indian startups (73 boards, 56 India postings)
- [ ] **Phase 1.7**: partnerships for Internshala / Unstop / campus feeds; let companies post fresher roles directly
- [x] **Phase 2a**: guided apply: tailored resume PDF, answer sheet, open the company's form, self-reported status
- [x] **Phase 2b**: Greenhouse forms filled in the app (questions answered, resume attached); the student taps Submit
- [x] **Phase 2c**: the same for Lever and Ashby forms
- [ ] **Phase 3**: Android and web beta, Sentry, PostHog, account deletion endpoint (required by Apple)
- [ ] **Phase 4**: iOS (Apple Developer Program, $99/yr), TestFlight, App Store
- [ ] **Phase 5**: RevenueCat paywall (free plan: 5 auto-applies a day; Pro: more)

## Rules the product keeps

- Never store users' passwords for job sites. Never bypass CAPTCHAs: those jobs go to guided apply.
- Tailoring only rephrases what's on the resume. It never invents skills or experience.
- Every submission is logged with a confirmation screenshot.
