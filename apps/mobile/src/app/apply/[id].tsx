import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnswerRow, PlanList } from '../../components/apply/AnswerRows';
import { Choice, SkillChips, Step } from '../../components/apply/Parts';
import { FormSheet } from '../../components/FormSheet';
import { InkButton } from '../../design/Buttons';
import { Motif } from '../../design/Motif';
import { Stamp } from '../../design/Stamp';
import { font, hash, ink, inkFor, motifFor, ticketNo, usePaper } from '../../design/tokens';
import { Body, Display, Mono, MonoBold, Serif } from '../../design/type';
import { draftAnswer, fetchAnswers, fetchApplication, fetchFormQuestions, fetchProfile, formTarget, reportApplication, saveAnswers } from '../../lib/api';
import { bus } from '../../lib/bus';
import {
  answerSheet,
  BANK_KEYS,
  buildFormFillScript,
  formPageUrl,
  isDraftable,
  mayFill,
  missingCount,
  pageFillCall,
  pageQuestions,
  planAnswers,
  resumeHtml,
  resumePdfBase64,
  saveResumePdf,
  stillNeeded,
  tailorResume,
  type Answer,
  type FillItem,
  type FormQuestion,
  type FormTarget,
  type PageField,
} from '../../lib/guided';
import { success, tick } from '../../lib/haptics';
import { openSheet } from '../../lib/links';
import { fetchResume, type Resume } from '../../lib/resume';
import type { Application, AppStatus, Profile } from '../../lib/types';

const GROUPS: { key: Answer['group']; label: string }[] = [
  { key: 'you', label: 'about you' },
  { key: 'links', label: 'links' },
  { key: 'education', label: 'education' },
  { key: 'work', label: 'work & eligibility' },
  { key: 'note', label: 'short answer' },
];
const SENT: AppStatus[] = ['applied', 'viewed', 'interview', 'offer', 'rejected'];
/** The in-app, pre-filled form needs a native WebView. */
const CAN_FILL = Platform.OS !== 'web';

/** The job's real application form (Greenhouse, Lever or Ashby) and its questions. */
interface JobForm {
  target: FormTarget;
  questions: FormQuestion[];
}

/**
 * Guided apply: everything for one application on one page.
 * 1. the resume, re-ordered for this job  2. answers ready to paste  3. the company's own form, then "did you send it?"
 */
export default function GuidedApply() {
  const p = usePaper();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [app, setApp] = useState<Application | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [resume, setResume] = useState<Resume | null>(null);
  const [bank, setBank] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jobForm, setJobForm] = useState<JobForm | null>(null);
  const [formChecked, setFormChecked] = useState(false);
  // No `fill`: a form we only see once the student reaches it on the site (Kula, SmartRecruiters…).
  const [form, setForm] = useState<{ url: string; fill?: string } | null>(null);
  const resumeFile = useRef<{ base64: string; name: string; type: string } | null>(null);
  /** Drafts for the form's open questions, by question key. Missing = being written; '' = couldn't be. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // Why a draft couldn't be written (out of credits, daily limit…), shown on its row instead of a silent blank.
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchApplication(id),
      fetchProfile(),
      fetchResume().catch(() => null),
      fetchAnswers().catch(() => ({}) as Record<string, string>),
    ])
      .then(([a, pr, r, b]) => {
        if (!alive) return;
        setApp(a);
        setProfile(pr);
        setResume(r);
        setBank(b);
      })
      .catch(() => {
        if (!alive) return;
        setError('failed to load');
        setApp(null);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  // Greenhouse, Lever, Ashby: read this form's own questions so we can answer them and fill the real page.
  const jobRef = app?.job ?? null;
  useEffect(() => {
    if (!jobRef) return;
    let alive = true;
    formTarget(jobRef)
      .then(async (target) => (target ? { target, questions: await fetchFormQuestions(target) } : null))
      .then((f) => alive && setJobForm(f))
      .catch(() => {}) // no questions: the generic answer sheet still works
      .finally(() => alive && setFormChecked(true));
    return () => {
      alive = false;
    };
  }, [jobRef]);

  const parsed = resume?.status === 'confirmed' || resume?.status === 'parsed' ? resume.parsed : null;
  const tailored = useMemo(() => (app && parsed ? tailorResume(parsed, app.job) : null), [app, parsed]);
  const sheet = useMemo(
    () =>
      app && profile
        ? answerSheet(app.job, { ...profile, locations: profile.locations ?? [], work_countries: profile.work_countries ?? [] }, parsed, bank, {
            matched: tailored?.matched,
          })
        : [],
    [app, profile, parsed, bank, tailored],
  );
  const basePlan = useMemo(
    () =>
      jobForm && app && sheet.length
        ? planAnswers({ questions: jobForm.questions, jobLocation: app.job.location, sheet, bank, workCountries: profile?.work_countries ?? [] })
        : null,
    [jobForm, app, sheet, bank, profile],
  );

  // Open questions ("Why Atlan?", "Tell us about a project…") the student hasn't answered themselves: Claude
  // drafts each one from their resume and this job post. Their own saved answer always wins over a draft.
  const toDraft = useMemo(
    () => (basePlan ?? []).filter((i) => isDraftable(i) && i.saveKey && !bank[i.saveKey]),
    [basePlan, bank],
  );
  const jobId = app?.job.id;
  const draftFor = useCallback((job: string, key: string, label: string, fresh = false) => {
    draftAnswer(job, label, fresh)
      .then((text) => setDrafts((d) => ({ ...d, [key]: text ?? '' })))
      .catch((e) => {
        setDraftErrors((x) => ({ ...x, [key]: (e as Error).message }));
        setDrafts((d) => ({ ...d, [key]: '' })); // no draft: the student writes it
      });
  }, []);
  const asked = useRef(new Set<string>()); // each question is sent once
  useEffect(() => {
    if (!jobId || !parsed) return;
    for (const { saveKey, label } of toDraft) {
      if (!saveKey || asked.current.has(saveKey)) continue;
      asked.current.add(saveKey);
      draftFor(jobId, saveKey, label);
    }
  }, [jobId, parsed, toDraft, draftFor]);

  // No form we can read (Kula, SmartRecruiters…): Claude drafts the general "why this company" note instead.
  const hasNote = sheet.some((a) => a.key === 'note');
  useEffect(() => {
    if (!formChecked || jobForm || !jobId || !parsed || !hasNote || note != null || !app) return;
    let alive = true;
    draftAnswer(jobId, `Why do you want to work at ${app.job.company_name} as a ${app.job.title}?`)
      .then((text) => alive && text && setNote(text))
      .catch(() => {}); // keep the template note
    return () => {
      alive = false;
    };
  }, [formChecked, jobForm, jobId, parsed, hasNote]); // eslint-disable-line react-hooks/exhaustive-deps

  const redraft = (item: FillItem) => {
    if (!jobId || !item.saveKey) return;
    const key = item.saveKey;
    setDrafts(({ [key]: _, ...rest }) => rest);
    setDraftErrors(({ [key]: _, ...rest }) => rest);
    draftFor(jobId, key, item.label, true);
  };

  const plan = useMemo(
    () =>
      basePlan?.map((i) => {
        const d = i.saveKey && !bank[i.saveKey] && isDraftable(i) ? drafts[i.saveKey] : undefined;
        return d ? { ...i, value: d, source: 'written' as const } : i;
      }) ?? null,
    [basePlan, drafts, bank],
  );
  const writing = useMemo(
    () => new Set(parsed ? toDraft.map((i) => i.saveKey!).filter((k) => drafts[k] == null) : []),
    [parsed, toDraft, drafts],
  );

  if (app === undefined) return <View style={{ flex: 1, backgroundColor: p.paper }} />;
  if (app === null)
    return (
      <View style={[styles.gone, { backgroundColor: p.paper }]}>
        <Display size={34}>{error ? 'Jammed.' : 'Not on the books.'}</Display>
        <Serif size={20} color={p.inkSoft}>
          {error ? 'Couldn’t load this application. Check your connection and open it again.' : 'This application was withdrawn or never existed.'}
        </Serif>
      </View>
    );

  const job = app.job;
  const c = inkFor(job.company_name);
  const sent = SENT.includes(app.status);
  const left = plan ? stillNeeded(plan).length : missingCount(sheet);
  // No form we can read ahead (Kula, SmartRecruiters…): fill it on their page once the student gets there.
  // Workday asks them to make an account first, so that one stays manual.
  const PAGE_FILL = CAN_FILL && formChecked && !jobForm && job.ats !== 'workday';

  const report = async (status: AppStatus) => {
    setBusy(status);
    setError(null);
    try {
      await reportApplication(app.id, status);
      setApp({ ...app, status, method: app.method ?? 'guided', submitted_at: app.submitted_at ?? (status === 'applied' ? new Date().toISOString() : null) });
      bus.emit('ledger');
      if (status === 'applied' || status === 'offer' || status === 'interview') success();
      else tick();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  /** They opened the form: the ledger says "your turn" from now on. Not worth stopping them over if it fails. */
  const markStarted = () => {
    if (sent || app.status === 'needs_user') return;
    reportApplication(app.id, 'needs_user')
      .then(() => {
        setApp((a) => (a && !SENT.includes(a.status) ? { ...a, status: 'needs_user', method: 'guided' } : a));
        bus.emit('ledger');
      })
      .catch(() => {});
  };

  const openForm = async () => {
    setError(null);
    markStarted();
    try {
      await openSheet(job.apply_url);
      setOpened(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const makeResumeFile = async () => {
    if (!tailored) return null;
    const name = (tailored.resume.name ?? 'Resume').replace(/[^\p{L}\p{N}]+/gu, '_');
    return {
      base64: await resumePdfBase64(resumeHtml(tailored.resume, tailored.matched, { printerMargins: Platform.OS === 'ios' })),
      name: `${name}_${job.company_name.replace(/[^\p{L}\p{N}]+/gu, '_')}.pdf`,
      type: 'application/pdf',
    };
  };

  // Their page in the app (Kula, SmartRecruiters…): the student taps the site's own Apply, and when the form
  // appears we read it, answer it like any other form, and type the answers in.
  const openOnPage = async () => {
    setBusy('form');
    setError(null);
    try {
      resumeFile.current = await makeResumeFile();
      markStarted();
      setForm({ url: job.apply_url });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const answerPage = async (fields: PageField[]): Promise<string | null> => {
    const items = planAnswers({ questions: pageQuestions(fields), jobLocation: job.location, sheet, bank, workCountries: profile?.work_countries ?? [] });
    // Open questions ("Why Cashfree?"): written from their resume and this job, as on the other forms. Their
    // own saved answer always wins. A few at most, and never more than half a minute.
    const open = items.filter((i) => isDraftable(i) && i.saveKey && !bank[i.saveKey]).slice(0, 5);
    if (parsed && open.length) {
      const timeout = new Promise<null>((r) => setTimeout(() => r(null), 30_000));
      await Promise.all(
        open.map((i) =>
          Promise.race([draftAnswer(job.id, i.label), timeout])
            .then((text) => {
              if (text) Object.assign(i, { value: text, source: 'written' });
            })
            .catch(() => {}), // left for the student
        ),
      );
    }
    return items.some((i) => i.value != null || i.role === 'resume') ? pageFillCall(items, resumeFile.current) : null;
  };

  // Fill the real form in the app: tailored PDF attached, answers typed in. The student taps Submit.
  const openFilled = async () => {
    if (!jobForm || !plan) return;
    setBusy('form');
    setError(null);
    try {
      const file = await makeResumeFile();
      markStarted();
      setForm({ url: formPageUrl(jobForm.target), fill: buildFormFillScript(jobForm.target.ats, plan, file) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const savePlanAnswer = async (key: string, value: string) => {
    const v = value.trim();
    if (!v || bank[key] === v) return;
    setBank((b) => ({ ...b, [key]: v }));
    await saveAnswers({ [key]: v }).catch((e) => setError((e as Error).message));
  };

  const savePdf = async () => {
    if (!tailored) return;
    setBusy('pdf');
    setError(null);
    try {
      await saveResumePdf(resumeHtml(tailored.resume, tailored.matched, { printerMargins: Platform.OS === 'ios' }), `${tailored.resume.name ?? 'Resume'} – ${job.company_name}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const saveBank = async (key: string, value: string) => {
    const v = value.trim();
    if (key === 'note') return setNote(v || null);
    if (!v || bank[key] === v || !(BANK_KEYS as readonly string[]).includes(key)) return;
    setBank((b) => ({ ...b, [key]: v }));
    await saveAnswers({ [key]: v }).catch((e) => setError((e as Error).message));
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 150 }} keyboardShouldPersistTaps="handled">
        {/* header */}
        <View style={[styles.header, { backgroundColor: c.bg, paddingTop: insets.top + 14 }]}>
          <View style={StyleSheet.absoluteFill}>
            <Motif kind={motifFor(job.company_name)} color={c.partner} line={c.on} seed={hash(job.company_name)} />
          </View>
          <View style={styles.headerRow}>
            <MonoBold color={c.on}>guided apply · Nº {ticketNo(job.id)}</MonoBold>
            <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/tracker'))} hitSlop={12} style={[styles.close, { backgroundColor: c.on }]}>
              <MonoBold color={c.bg} style={{ fontSize: 14 }}>✕</MonoBold>
            </Pressable>
          </View>
          <Animated.View entering={FadeInDown.springify().damping(15)}>
            <View style={[styles.titleCard, { backgroundColor: p.paper }]}>
              <Display size={30} style={{ letterSpacing: -1 }}>{job.company_name}</Display>
              <Serif size={21} color={p.inkSoft}>{job.title}</Serif>
            </View>
          </Animated.View>
          {sent && (
            <Animated.View entering={ZoomIn.springify().damping(10)} style={styles.stamp}>
              <View style={{ transform: [{ scale: 0.8 }] }}>
                <Stamp label={app.status === 'applied' ? 'SENT' : app.status.toUpperCase()} color={app.status === 'rejected' ? ink.pink.bg : ink.green.bg} tilt={-12} />
              </View>
            </Animated.View>
          )}
        </View>

        {/* 1 · resume */}
        <Step n={1} title="Your resume, re-set for this job" line="Same facts, new order: what they ask for comes first. Nothing added, nothing reworded.">
          {tailored ? (
            <View style={[styles.card, { borderColor: p.ink }]}>
              {!tailored.matched.length && !tailored.missing.length && (
                <Serif size={18} color={p.inkSoft} style={{ marginBottom: 4 }}>
                  This posting doesn’t name specific skills, so your resume keeps its own order. Your fundamentals do the talking.
                </Serif>
              )}
              <SkillChips label="they want · you have" skills={tailored.matched} kind="have" />
              <SkillChips label="they want · not on your resume (so we don't claim it)" skills={tailored.missing} kind="missing" />
              {tailored.evidence.length > 0 && (
                <View style={{ gap: 4, marginTop: 4 }}>
                  <Mono color={p.inkSoft} style={{ fontSize: 9 }}>where your resume proves it</Mono>
                  {tailored.evidence.slice(0, 5).map((e) => (
                    <Body key={e.skill} size={14} style={{ lineHeight: 19 }}>
                      <Body size={14} style={{ fontFamily: font.monoBold }}>{e.skill}</Body> · {e.where.join(', ') || 'Skills'}
                    </Body>
                  ))}
                </View>
              )}
              <View style={{ flexDirection: 'row', marginTop: 12 }}>
                <InkButton label="Save tailored PDF" sub="A4 · ats-friendly · your facts only" busy={busy === 'pdf'} onPress={savePdf} />
              </View>
            </View>
          ) : (
            <Pressable onPress={() => router.push('/resume')} style={[styles.card, styles.dashed, { borderColor: p.ink }]}>
              <Serif size={20} color={p.inkSoft}>Add and proof your resume first. We tailor from it and never invent anything.</Serif>
              <MonoBold color={p.accent}>add resume →</MonoBold>
            </Pressable>
          )}
        </Step>

        {/* 2 · answers */}
        <Step
          n={2}
          title="Answers, ready to paste"
          line={
            plan
              ? left
                ? `${left} required question${left === 1 ? '' : 's'} on their form still need${left === 1 ? 's' : ''} you. Answer once and we remember it.`
                : `Every question on ${job.company_name}'s form, answered from what you told us.`
              : left
                ? `${left} still need you. Fill them once and we remember them for every form.`
                : 'Everything a standard form asks. Tap to copy.'
          }
        >
          {plan && <PlanList items={plan} onSave={savePlanAnswer} writing={writing} draftErrors={draftErrors} onRedraft={redraft} />}
          {!plan && GROUPS.map((g) => {
            const rows = sheet.filter((a) => a.group === g.key && (a.value != null || a.editable || g.key !== 'links'));
            if (!rows.length) return null;
            return (
              <View key={g.key} style={{ marginBottom: 12 }}>
                <Mono color={p.inkSoft} style={{ fontSize: 9, marginBottom: 4 }}>{g.label}</Mono>
                {rows.map((a) => (
                  <AnswerRow key={`${a.key}:${a.value ?? ''}`} a={a.key === 'note' && note ? { ...a, value: note } : a} onSave={saveBank} />
                ))}
              </View>
            );
          })}
        </Step>

        {/* 3 · send */}
        <Step
          n={3}
          title={sent ? 'Sent. Now the waiting.' : 'Send it on their form'}
          line={
            sent
              ? 'Tell us when you hear back, so your ledger stays true.'
              : plan && CAN_FILL
                ? `Opens ${job.company_name}'s own form with your answers and tailored resume already in. Check it, tick what's yours to tick, tap Submit.`
                : PAGE_FILL
                  ? `Opens ${job.company_name}'s job page in the app. Tap their Apply button; when the form opens we fill in your details and tailored resume. Check it, tap Submit.`
                : `Opens ${job.company_name}'s own application page. Attach the PDF, paste the answers, submit.`
          }
        >
          {!sent && plan && CAN_FILL && (
            <View style={{ flexDirection: 'row', marginBottom: 12 }}>
              <InkButton label="Open the form, filled in" sub="you review · you tap submit" busy={busy === 'form'} onPress={openFilled} />
            </View>
          )}
          {!sent && PAGE_FILL && (
            <View style={{ flexDirection: 'row', marginBottom: 12 }}>
              <InkButton label="Apply in the app, filled in" sub="tap their apply · we fill the form" busy={busy === 'form'} onPress={openOnPage} />
            </View>
          )}
          {!sent && PAGE_FILL ? (
            <Pressable onPress={openForm} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
              <Mono color={p.inkSoft} style={{ textTransform: 'none' }}>Or open it blank in the browser →</Mono>
            </Pressable>
          ) : !sent && plan && CAN_FILL ? (
            <Pressable onPress={openForm} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
              <Mono color={p.inkSoft} style={{ textTransform: 'none' }}>Or open it blank in the browser →</Mono>
            </Pressable>
          ) : (
            !sent && (
              <View style={{ flexDirection: 'row' }}>
                <InkButton label="Open application form" sub={`${job.ats} · ${opened ? 'open it again' : 'in-app browser'}`} onPress={openForm} />
              </View>
            )
          )}
          {!sent && opened && (
            <Animated.View entering={FadeInDown.springify().damping(15)} style={[styles.card, { borderColor: p.ink, marginTop: 14 }]}>
              <Display size={24} style={{ letterSpacing: -0.6 }}>Did you submit it?</Display>
              <View style={styles.choices}>
                <Choice label="Yes, it’s sent" color={ink.green.bg} busy={busy === 'applied'} onPress={() => report('applied')} />
                <Choice label="Not yet" onPress={() => setOpened(false)} />
              </View>
            </Animated.View>
          )}
          {!sent && !opened && (
            <Pressable onPress={() => report('applied')} hitSlop={8} style={{ marginTop: 12, alignSelf: 'flex-start' }}>
              <Mono color={p.inkSoft} style={{ textTransform: 'none' }}>Already applied another way? Mark it sent →</Mono>
            </Pressable>
          )}
          {sent && (
            <Animated.View entering={FadeIn} style={styles.choices}>
              {(['interview', 'offer', 'rejected'] as const).map((s) => (
                <Choice
                  key={s}
                  label={s === 'interview' ? 'Got an interview' : s === 'offer' ? 'Got an offer!' : 'Heard no'}
                  color={app.status === s ? (s === 'rejected' ? ink.pink.bg : s === 'offer' ? ink.yellow.bg : ink.lilac.bg) : undefined}
                  busy={busy === s}
                  onPress={() => (app.status === s ? report('applied') : report(s))}
                />
              ))}
            </Animated.View>
          )}
          {error && <MonoBold color={ink.pink.bg} style={{ marginTop: 12, textTransform: 'none' }}>{error}</MonoBold>}
        </Step>
      </ScrollView>
      {form && (
        <FormSheet
          visible
          url={form.url}
          company={job.company_name}
          trusted={(page) => mayFill(page, { apply_url: job.apply_url, listed: job.ats === 'himalayas' })}
          fill={form.fill}
          onFields={form.fill ? undefined : answerPage}
          onSubmitted={() => report('applied')}
          onClose={() => {
            setForm(null);
            if (!SENT.includes(app.status)) setOpened(true);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gone: { flex: 1, padding: 28, justifyContent: 'center', gap: 8 },
  header: { paddingHorizontal: 18, paddingBottom: 22, overflow: 'hidden', minHeight: 230, justifyContent: 'space-between' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  close: { width: 34, height: 34, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  titleCard: { borderRadius: 20, padding: 16, marginTop: 60, transform: [{ rotate: '-1deg' }] },
  stamp: { position: 'absolute', right: 8, bottom: 70 },
  card: { borderWidth: 2, borderRadius: 20, padding: 16 },
  dashed: { borderStyle: 'dashed', gap: 6 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
});
