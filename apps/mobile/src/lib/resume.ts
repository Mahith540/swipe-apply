// Resume upload + parsing, client side.
// The parsed-resume type comes from supabase/functions/_shared/parseResume.ts (the parser runs on the server).

import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { functionError, updateProfile } from './api';
import { isDemo, supabase } from './supabase';

import { PARSER_VERSION, type ParsedResume } from '../../../../supabase/functions/_shared/parseResume.ts';
export type { ParsedResume };

export interface Resume {
  id: string;
  file_name: string | null;
  status: 'uploaded' | 'parsed' | 'failed' | 'confirmed';
  parsed: ParsedResume | null;
  error: string | null;
  created_at: string;
  confirmed_at: string | null;
}

export const MAX_BYTES = 5 * 1024 * 1024;

export type PickedFile = { name: string; size: number | null; read: () => Promise<ArrayBuffer> };

/** Opens the system file picker for one PDF. Returns null if the user cancels. */
export async function pickResume(): Promise<PickedFile | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  return {
    name: a.name,
    size: a.size ?? a.file?.size ?? null,
    read: () => (Platform.OS === 'web' && a.file ? a.file.arrayBuffer() : new File(a.uri).arrayBuffer()),
  };
}

/* ------------------------------------------------------------------ demo */

const DEMO_PARSED: ParsedResume = {
  version: PARSER_VERSION,
  name: 'Jordan A. Rivera',
  email: 'jordan.rivera@example.edu',
  phone: '(617) 555-0142',
  location: 'Boston, MA',
  links: [
    { label: 'LinkedIn', url: 'https://linkedin.com/in/jordanrivera' },
    { label: 'GitHub', url: 'https://github.com/jrivera' },
  ],
  gradYear: 2027,
  education: [{ school: 'Northeastern University', degree: 'B.S. in Computer Science, Minor in Mathematics', gpa: '3.82/4.0', gradYear: 2027, expected: true, dates: 'Expected May 2027' }],
  experience: [
    { company: 'Wayfair', title: 'Software Engineer Co-op', location: 'Boston, MA', dates: 'June 2025 – December 2025', bullets: ['Built a TypeScript service that cut checkout latency by 18% for 2M weekly users.', 'Wrote integration tests in Jest and moved the service to Kubernetes.'] },
    { company: 'Khoury College of Computer Sciences', title: 'Teaching Assistant', location: null, dates: 'Jan 2025 – May 2025', bullets: ['Held weekly office hours for 120 students in Fundamentals of Computer Science.'] },
  ],
  projects: [{ name: 'Campus Eats', stack: ['React Native', 'Firebase', 'Node.js'], bullets: ['Shipped a food-ordering app used by 900 students.'] }],
  skills: ['Java', 'Python', 'TypeScript', 'C++', 'SQL', 'React', 'React Native', 'Express', 'Spring Boot', 'Git', 'Docker', 'Kubernetes', 'AWS', 'PostgreSQL', 'Firebase', 'Node.js', 'Jest', 'Machine Learning'],
  skillGroups: [],
  sections: ['education', 'experience', 'projects', 'skills'],
  warnings: [],
};

let demoResume: Resume | null = null;

/* ------------------------------------------------------------------ api */

/**
 * Uploads the PDF to the user's private folder and parses it on the server. It becomes their resume only once it
 * has been read: a PDF we can't read leaves the one they had in place.
 */
export async function uploadAndParse(file: PickedFile): Promise<Resume> {
  if (file.size != null && file.size > MAX_BYTES) throw new Error('That PDF is over 5 MB.');

  if (isDemo) {
    await new Promise((r) => setTimeout(r, 2200)); // let the press animation play
    demoResume = {
      id: 'demo-resume',
      file_name: file.name,
      status: 'parsed',
      parsed: DEMO_PARSED,
      error: null,
      created_at: new Date().toISOString(),
      confirmed_at: null,
    };
    return demoResume;
  }

  const sb = supabase!;
  const user = (await sb.auth.getSession()).data.session?.user;
  if (!user) throw new Error('Sign in first.');

  const bytes = await file.read();
  if (bytes.byteLength > MAX_BYTES) throw new Error('That PDF is over 5 MB.');

  const path = `${user.id}/${Date.now()}.pdf`;
  const up = await sb.storage.from('resumes').upload(path, bytes, { contentType: 'application/pdf', upsert: false });
  if (up.error) throw new Error(up.error.message);

  const ins = await sb
    .from('resumes')
    .insert({ user_id: user.id, storage_path: path, file_name: file.name.slice(0, 200), size_bytes: bytes.byteLength })
    .select('id')
    .single();
  if (ins.error) {
    await sb.storage.from('resumes').remove([path]).catch(() => {});
    throw new Error('Couldn’t save that file. Try again.');
  }

  const fn = await sb.functions.invoke('parse-resume', { body: { resume_id: ins.data.id } });
  if (fn.error) {
    const why = await functionError(fn.error);
    await removeResumes([{ id: ins.data.id, storage_path: path }]).catch(() => {});
    throw why;
  }
  const prim = await sb.rpc('set_primary_resume', { p_resume_id: ins.data.id });
  if (prim.error) throw new Error(prim.error.message);

  const resume = await fetchResume();
  if (!resume) throw new Error('Upload finished but the resume was not found.');
  return resume;
}

/** Deletes resumes and their files: the file first, so a failure never leaves one nobody can find. */
async function removeResumes(rows: { id: string; storage_path: string }[]) {
  if (!rows.length) return;
  const files = await supabase!.storage.from('resumes').remove(rows.map((r) => r.storage_path));
  if (files.error) throw files.error;
  await supabase!.from('resumes').delete().in('id', rows.map((r) => r.id));
}

const RESUME_COLUMNS = 'id, file_name, status, parsed, error, created_at, confirmed_at';

export async function fetchResume(): Promise<Resume | null> {
  if (isDemo) return demoResume;
  const { data, error } = await supabase!.from('resumes').select(RESUME_COLUMNS).eq('is_primary', true).maybeSingle();
  if (error) throw new Error(error.message);
  const resume = data as Resume | null;
  // Read by an older parser that dropped parts of it (certifications…): read the same PDF again.
  if (resume?.parsed && (resume.parsed.version ?? 1) < PARSER_VERSION && (resume.status === 'parsed' || resume.status === 'confirmed')) {
    return (rereading[resume.id] ??= reread(resume).catch(() => resume));
  }
  return resume;
}

const rereading: Record<string, Promise<Resume>> = {};

/**
 * Parses the stored PDF again with the current parser. A confirmed resume stays confirmed, keeping what the
 * student corrected on the proof sheet (name, class year, skills); everything else comes from the new read.
 */
async function reread(old: Resume): Promise<Resume> {
  const sb = supabase!;
  const fn = await sb.functions.invoke('parse-resume', { body: { resume_id: old.id } });
  if (fn.error) throw fn.error;
  const fresh = (fn.data as { parsed?: ParsedResume } | null)?.parsed;
  if (!fresh || (fresh.version ?? 1) < PARSER_VERSION) throw new Error('Parser not updated yet.');
  if (old.status !== 'confirmed') return { ...old, parsed: fresh, status: 'parsed' };
  const kept: ParsedResume = { ...fresh, name: old.parsed!.name, gradYear: old.parsed!.gradYear, skills: old.parsed!.skills };
  return { ...old, parsed: kept }; // the server kept the corrections and the "confirmed" mark as well
}

/**
 * The user reviewed the proof sheet. Saves their corrections and copies
 * name, class year and skills onto the profile used for matching.
 */
export async function confirmResume(resume: Resume, edits: { name: string | null; gradYear: number | null; skills: string[] }) {
  const parsed: ParsedResume = { ...resume.parsed!, name: edits.name, gradYear: edits.gradYear, skills: edits.skills };
  const now = new Date().toISOString();
  if (isDemo) {
    demoResume = { ...resume, parsed, status: 'confirmed', confirmed_at: now };
    await updateProfile({ full_name: edits.name, grad_year: edits.gradYear, skills: edits.skills });
    return demoResume;
  }
  const sb = supabase!;
  const r = await sb.from('resumes').update({ parsed, status: 'confirmed', confirmed_at: now }).eq('id', resume.id);
  if (r.error) throw new Error(r.error.message);
  await updateProfile({ full_name: edits.name, grad_year: edits.gradYear, skills: edits.skills });
  // This one replaces the ones before it: don't keep old copies of someone's resume around. Best effort.
  const old = await sb.from('resumes').select('id, storage_path').neq('id', resume.id).eq('is_primary', false);
  if (old.data?.length) await removeResumes(old.data).catch(() => {});
  return { ...resume, parsed, status: 'confirmed' as const, confirmed_at: now };
}
