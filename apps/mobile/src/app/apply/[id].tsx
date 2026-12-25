import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FormSheet } from '../../components/FormSheet';
import { InkButton } from '../../design/Buttons';
import { alpha, Motif } from '../../design/Motif';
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
  missingCount,
  PAGE_SCAN_SCRIPT,
  pageFillCall,
  pageQuestions,
  planAnswers,
  resumeHtml,
  resumePdfBase64,
  saveResumePdf,
  SOURCE_LABEL,
  stillNeeded,
  tailorResume,
  type Answer,
  type FillItem,
  type FormQuestion,
  type FormTarget,
  type PageField,
} from '../../lib/guided';
import { success, tick } from '../../lib/haptics';
import { fetchResume, type Resume } from '../../lib/resume';
import type { Application, AppStatus, Profile } from '../../lib/types';

const GROUPS: { key: Answer['group']; label: string }[] = [
  { key: 'you', label: 'about you' },
  { key: 'links', label: 'links' },
  { key: 'education', label: 'education' },
  { key: 'work', label: 'work & eligibility' },
  { key: 'note', label: 'short answer' },
];
/** A draft being written. */
const BUSY = '\u0000busy';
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
  // page: a form we only see once the student reaches it on the site (Kula, SmartRecruiters…).
  const [form, setForm] = useState<{ url: string; script: string; page?: boolean } | null>(null);
  const resumeFile = useRef<{ base64: string; name: string; type: string } | null>(null);
  /** Claude's drafts for the form's open questions, by question key: text, or 'busy' while it writes. */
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
      .catch(() => alive && setApp(null));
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
  useEffect(() => {
    if (!jobId || !parsed) return;
    const todo = toDraft.filter((i) => drafts[i.saveKey!] == null);
    if (!todo.length) return;
    setDrafts((d) => ({ ...d, ...Object.fromEntries(todo.map((i) => [i.saveKey!, BUSY])) }));
    for (const i of todo) {
      draftAnswer(jobId, i.label)
        .then((text) => setDrafts((d) => ({ ...d, [i.saveKey!]: text ?? '' })))
        .catch((e) => {
          setDraftErrors((x) => ({ ...x, [i.saveKey!]: (e as Error).message }));
          setDrafts((d) => ({ ...d, [i.saveKey!]: '' })); // no draft: the student writes it
        });
    }
  }, [jobId, parsed, toDraft]); // eslint-disable-line react-hooks/exhaustive-deps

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
    setDrafts((d) => ({ ...d, [key]: BUSY }));
    setDraftErrors(({ [key]: _, ...rest }) => rest);
    draftAnswer(jobId, item.label, true)
      .then((text) => setDrafts((d) => ({ ...d, [key]: text ?? '' })))
      .catch((e) => {
        setDraftErrors((x) => ({ ...x, [key]: (e as Error).message }));
        setDrafts((d) => ({ ...d, [key]: '' }));
      });
  };

  const plan = useMemo(
    () =>
      basePlan?.map((i) => {
        const d = i.saveKey && !bank[i.saveKey] && isDraftable(i) ? drafts[i.saveKey] : undefined;
        return d && d !== BUSY ? { ...i, value: d, source: 'written' as const } : i;
      }) ?? null,
    [basePlan, drafts, bank],
  );
  const writing = useMemo(() => new Set(Object.keys(drafts).filter((k) => drafts[k] === BUSY)), [drafts]);

  if (app === undefined) return <View style={{ flex: 1, backgroundColor: p.paper }} />;
  if (app === null)
    return (
      <View style={[styles.gone, { backgroundColor: p.paper }]}>
        <Display size={34}>Not on the books.</Display>
        <Serif size={20} color={p.inkSoft}>This application was withdrawn or never existed.</Serif>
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

  const openForm = async () => {
    setError(null);
    if (!sent && app.status !== 'needs_user') {
      reportApplication(app.id, 'needs_user')
        .then(() => {
          setApp((a) => (a ? { ...a, status: 'needs_user', method: 'guided' } : a));
          bus.emit('ledger');
        })
        .catch(() => {});
    }
    await WebBrowser.openBrowserAsync(job.apply_url).catch((e) => setError((e as Error).message));
    setOpened(true);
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
      if (app.status !== 'needs_user') {
        reportApplication(app.id, 'needs_user')
          .then(() => {
            setApp((a) => (a ? { ...a, status: 'needs_user', method: 'guided' } : a));
            bus.emit('ledger');
          })
          .catch(() => {});
      }
      setForm({ url: job.apply_url, script: PAGE_SCAN_SCRIPT, page: true });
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
      if (app.status !== 'needs_user') {
        reportApplication(app.id, 'needs_user')
          .then(() => {
            setApp((a) => (a ? { ...a, status: 'needs_user', method: 'guided' } : a));
            bus.emit('ledger');
          })
          .catch(() => {});
      }
      setForm({ url: formPageUrl(jobForm.target), script: buildFormFillScript(jobForm.target.ats, plan, file) });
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
          script={form.script}
          company={job.company_name}
          onFields={form.page ? answerPage : undefined}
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

/** Each question on their form and what goes in it. Unanswered ones get an input right here. */
function PlanList({ items, onSave, writing, draftErrors, onRedraft }: { items: FillItem[]; onSave: (key: string, value: string) => void; writing: Set<string>; draftErrors?: Record<string, string>; onRedraft: (item: FillItem) => void }) {
  const p = usePaper();
  const shown = items.filter((i) => i.source !== 'voluntary');
  const optional = items.length - shown.length;
  return (
    <View>
      {shown.map((i) => (
        <PlanRow key={`${i.name}:${i.value ?? ''}`} item={i} onSave={onSave} writing={!!i.saveKey && writing.has(i.saveKey)} failed={i.saveKey ? draftErrors?.[i.saveKey] : undefined} onRedraft={onRedraft} />
      ))}
      {optional > 0 && (
        <Mono color={p.inkSoft} style={{ textTransform: 'none', marginTop: 10 }}>
          {optional} optional question{optional === 1 ? '' : 's'} (like gender or pronouns) left blank. Answer them on the form if you want to.
        </Mono>
      )}
    </View>
  );
}

function PlanRow({ item, onSave, writing, failed, onRedraft }: { item: FillItem; onSave: (key: string, value: string) => void; writing: boolean; failed?: string; onRedraft: (item: FillItem) => void }) {
  const p = usePaper();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.value ?? '');
  const canEdit = !!item.saveKey && item.kind !== 'file';
  const needs = item.value == null && item.source === 'you' && !writing;
  const typing = canEdit && (editing || needs);
  const save = (v: string) => {
    if (item.saveKey) onSave(item.saveKey, v);
    setEditing(false);
  };
  const tag = writing
    ? 'writing a draft for this job…'
    : item.value == null && item.source !== 'consent' ? (item.required ? 'needs you' : 'optional · left blank') : SOURCE_LABEL[item.source];

  return (
    <View style={[styles.answer, { borderColor: p.rule, alignItems: 'flex-start' }]}>
      <View style={{ flex: 1 }}>
        <Mono color={p.inkSoft} style={{ textTransform: 'none', letterSpacing: 0.3 }}>
          {item.label}
          {item.required ? ' *' : ''}
        </Mono>
        {typing && item.options?.length ? (
          <View style={[styles.choices, { marginTop: 6 }]}>
            {item.options.map((o) => (
              <Pressable key={o} onPress={() => save(o)} style={[styles.option, { borderColor: p.ink, backgroundColor: o === item.value ? ink.green.bg : 'transparent' }]}>
                <Body size={14} color={o === item.value ? ink.green.on : p.ink}>{o}</Body>
              </Pressable>
            ))}
          </View>
        ) : typing ? (
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onBlur={() => save(draft)}
            onSubmitEditing={() => save(draft)}
            multiline={item.kind === 'textarea'}
            placeholder={item.required ? 'needed for this form' : 'optional'}
            placeholderTextColor={alpha(p.ink, 0.35)}
            style={[styles.input, { color: p.ink, borderColor: needs && item.required ? ink.yellow.bg : p.ink }, item.kind === 'textarea' && { minHeight: 92 }]}
          />
        ) : (
          <Pressable onLongPress={() => canEdit && setEditing(true)} disabled={!canEdit}>
            <Body size={16} color={item.value == null ? p.inkSoft : p.ink} style={{ lineHeight: 22 }} numberOfLines={item.kind === 'textarea' ? 4 : 2}>
              {item.value ?? (item.source === 'consent' ? 'You tick this on the form' : '—')}
            </Body>
          </Pressable>
        )}
        <Mono color={item.value == null && item.required && item.source === 'you' ? ink.pink.bg : p.inkSoft} style={{ fontSize: 9, textTransform: 'none', letterSpacing: 0.2, marginTop: 3 }}>
          {tag}
          {canEdit && !typing ? ' · hold to change' : ''}
        </Mono>
        {failed && item.value == null && (
          <Pressable onPress={() => onRedraft(item)} hitSlop={8} style={{ marginTop: 4, alignSelf: 'flex-start' }}>
            <Mono color={p.inkSoft} style={{ textTransform: 'none' }}>
              Couldn’t write a draft: {failed} <Mono color={p.ink} style={{ textTransform: 'none', textDecorationLine: 'underline' }}>try again</Mono>
            </Mono>
          </Pressable>
        )}
        {item.source === 'written' && !typing && (
          <Pressable onPress={() => onRedraft(item)} hitSlop={8} style={{ marginTop: 4, alignSelf: 'flex-start' }}>
            <Mono color={p.ink} style={{ fontSize: 9, textTransform: 'none', textDecorationLine: 'underline' }}>write another draft</Mono>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function Step({ n, title, line, children }: { n: number; title: string; line: string; children: React.ReactNode }) {
  const p = usePaper();
  return (
    <Animated.View entering={FadeInDown.delay(80 + n * 70).springify().damping(16)} style={styles.step}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginBottom: 12 }}>
        <View style={[styles.num, { backgroundColor: p.ink }]}>
          <Display size={20} color={p.paper}>{n}</Display>
        </View>
        <View style={{ flex: 1 }}>
          <Display size={24} style={{ letterSpacing: -0.7 }}>{title}</Display>
          <Body size={14} color={p.inkSoft} style={{ lineHeight: 19, marginTop: 2 }}>{line}</Body>
        </View>
      </View>
      {children}
    </Animated.View>
  );
}

function SkillChips({ label, skills, kind }: { label: string; skills: string[]; kind: 'have' | 'missing' }) {
  const p = usePaper();
  if (!skills.length) return null;
  return (
    <View style={{ gap: 6, marginBottom: 10 }}>
      <Mono color={p.inkSoft} style={{ fontSize: 9 }}>{label}</Mono>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {skills.map((s) => (
          <View key={s} style={[styles.chip, kind === 'have' ? { backgroundColor: ink.green.bg } : { borderWidth: 1.5, borderColor: p.ink, borderStyle: 'dashed' }]}>
            <Body size={13} color={kind === 'have' ? ink.green.on : p.ink} style={{ fontFamily: font.monoBold }}>{s}</Body>
          </View>
        ))}
      </View>
    </View>
  );
}

function AnswerRow({ a, onSave }: { a: Answer; onSave: (key: string, value: string) => void }) {
  const p = usePaper();
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(a.value ?? ''); // rows are keyed by value, so a new value remounts with a fresh draft

  const copy = async () => {
    if (!a.value) return;
    await Clipboard.setStringAsync(a.value);
    tick();
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  const empty = a.value == null;
  const typing = a.editable && (editing || empty);

  return (
    <View style={[styles.answer, { borderColor: p.rule }]}>
      <View style={{ flex: 1 }}>
        <Mono color={p.inkSoft} style={{ textTransform: 'none', letterSpacing: 0.3 }}>{a.label}</Mono>
        {typing ? (
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onBlur={() => {
              onSave(a.key, draft);
              setEditing(false);
            }}
            onSubmitEditing={() => {
              onSave(a.key, draft);
              setEditing(false);
            }}
            multiline={a.key === 'note'}
            placeholder="add this"
            placeholderTextColor={alpha(p.ink, 0.35)}
            style={[styles.input, { color: p.ink, borderColor: empty ? ink.yellow.bg : p.ink }, a.key === 'note' && { minHeight: 92 }]}
          />
        ) : (
          <Pressable onPress={copy} onLongPress={() => a.editable && setEditing(true)}>
            <Body size={16} color={empty ? p.inkSoft : p.ink} style={{ lineHeight: 22 }}>{a.value ?? 'Not on your resume'}</Body>
          </Pressable>
        )}
        {a.hint && <Mono color={p.inkSoft} style={{ fontSize: 9, textTransform: 'none', letterSpacing: 0.2, marginTop: 3 }}>{a.hint}{a.editable && !typing ? ' · hold to edit' : ''}</Mono>}
      </View>
      {!typing && a.value != null && (
        <Pressable onPress={copy} hitSlop={8} accessibilityLabel={`Copy ${a.label}`} style={[styles.copy, { borderColor: p.ink, backgroundColor: copied ? ink.green.bg : 'transparent' }]}>
          <MonoBold color={copied ? ink.green.on : p.ink} style={{ fontSize: 9 }}>{copied ? 'copied' : 'copy'}</MonoBold>
        </Pressable>
      )}
    </View>
  );
}

function Choice({ label, color, busy, onPress }: { label: string; color?: string; busy?: boolean; onPress: () => void }) {
  const p = usePaper();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [styles.choice, { borderColor: p.ink, backgroundColor: color ?? 'transparent', opacity: busy ? 0.5 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      <MonoBold color={color ? '#111' : p.ink}>{busy ? '…' : label}</MonoBold>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gone: { flex: 1, padding: 28, justifyContent: 'center', gap: 8 },
  header: { paddingHorizontal: 18, paddingBottom: 22, overflow: 'hidden', minHeight: 230, justifyContent: 'space-between' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  close: { width: 34, height: 34, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  titleCard: { borderRadius: 20, padding: 16, marginTop: 60, transform: [{ rotate: '-1deg' }] },
  stamp: { position: 'absolute', right: 8, bottom: 70 },
  step: { paddingHorizontal: 18, paddingTop: 26, maxWidth: 680, width: '100%', alignSelf: 'center' },
  num: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-6deg' }] },
  card: { borderWidth: 2, borderRadius: 20, padding: 16 },
  dashed: { borderStyle: 'dashed', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  answer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1.5, borderStyle: 'dashed' },
  input: { fontFamily: font.body, fontSize: 16, borderWidth: 2, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, marginTop: 4, textAlignVertical: 'top' },
  copy: { borderWidth: 2, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 7 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  choice: { borderWidth: 2, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 10 },
  option: { borderWidth: 1.5, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
});
