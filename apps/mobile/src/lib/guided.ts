// Guided apply helpers: the tailored resume as a printable page, and saving it as a PDF.
// Tailoring and the answer sheet live with the server code so they can be tested (and later reused by workers).

import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import type { ParsedResume } from './resume';

export {
  answerSheet,
  BANK_KEYS,
  missingCount,
  type Answer,
} from '../../../../supabase/functions/_shared/answers.ts';
export { tailorResume, type Tailored } from '../../../../supabase/functions/_shared/tailor.ts';
export {
  formUrl,
  parseGreenhouseUrl,
  planFill,
  questionsUrl,
  SOURCE_LABEL,
  stillNeeded,
  type FillItem,
  type GhJob,
} from '../../../../supabase/functions/_shared/greenhouse.ts';
export { buildFillScript, type FillMessage } from '../../../../supabase/functions/_shared/greenhouseFill.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * A plain, single-column, ATS-friendly page: real text (not images), standard headings, no tables.
 * Skills the job asks for are set in bold so a recruiter's eye lands on them.
 */
export function resumeHtml(r: ParsedResume, matched: string[]): string {
  const hot = new Set(matched.map((s) => s.toLowerCase()));
  const skill = (s: string) => (hot.has(s.toLowerCase()) ? `<b>${esc(s)}</b>` : esc(s));
  const contact = [r.email, r.phone, r.location, ...r.links.map((l) => l.url)].filter(Boolean).map((x) => esc(x!)).join(' · ');
  const section = (title: string, body: string) => (body ? `<h2>${title}</h2>${body}` : '');
  const bullets = (xs: string[]) => (xs.length ? `<ul>${xs.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '');

  const education = r.education
    .map(
      (e) => `<div class="row"><b>${esc(e.school || e.degree || '')}</b><span>${esc(e.dates ?? (e.gradYear ? String(e.gradYear) : ''))}</span></div>
      ${e.school && e.degree ? `<div>${esc(e.degree)}${e.gpa ? ` · ${e.gpa.includes('%') ? 'Percentage' : 'CGPA'} ${esc(e.gpa)}` : ''}</div>` : ''}`,
    )
    .join('');
  const skills = r.skillGroups.length
    ? r.skillGroups.map((g) => `<div>${g.label ? `<b>${esc(g.label)}:</b> ` : ''}${g.items.map(skill).join(', ')}</div>`).join('')
    : r.skills.length
      ? `<div>${r.skills.map(skill).join(', ')}</div>`
      : '';
  const experience = r.experience
    .map(
      (e) => `<div class="row"><b>${esc(e.title ? `${e.title}, ${e.company}` : e.company)}</b><span>${esc(e.dates ?? '')}</span></div>
      ${e.location ? `<div class="soft">${esc(e.location)}</div>` : ''}${bullets(e.bullets)}`,
    )
    .join('');
  const projects = r.projects
    .map((p) => `<div class="row"><b>${esc(p.name)}</b><span>${p.stack.map(skill).join(', ')}</span></div>${bullets(p.bullets)}`)
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(r.name ?? 'Resume')}</title><style>
    @page { size: A4; margin: 14mm 15mm; }
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #111; font-size: 10.5pt; line-height: 1.35; margin: 0; }
    h1 { font-size: 20pt; margin: 0 0 2px; letter-spacing: -0.3px; }
    h2 { font-size: 10.5pt; text-transform: uppercase; letter-spacing: 1px; border-bottom: 1px solid #111; margin: 12px 0 5px; padding-bottom: 2px; }
    .row { display: flex; justify-content: space-between; gap: 12px; margin-top: 5px; }
    .row span { color: #444; white-space: nowrap; }
    .soft, .contact { color: #444; }
    ul { margin: 3px 0 0 16px; padding: 0; } li { margin: 1px 0; }
  </style></head><body>
    <h1>${esc(r.name ?? '')}</h1><div class="contact">${contact}</div>
    ${section('Education', education)}
    ${section('Skills', skills)}
    ${section('Experience', experience)}
    ${section('Projects', projects)}
  </body></html>`;
}

/** The tailored resume as a base64 PDF, for attaching inside the in-app form (native only). */
export async function resumePdfBase64(html: string): Promise<string> {
  const { base64 } = await Print.printToFileAsync({ html, width: 595, height: 842, base64: true });
  if (!base64) throw new Error('Could not make the resume PDF.');
  return base64;
}

/** Native: render to a PDF and open the share sheet (Save to Files, Drive, mail…). Web: the browser's print dialog. */
export async function saveResumePdf(html: string, title: string): Promise<void> {
  if (Platform.OS === 'web') {
    const w = window.open('', '_blank');
    if (!w) throw new Error('Your browser blocked the new tab. Allow pop-ups for this site and try again.');
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300); // let fonts and layout settle; the dialog offers "Save as PDF"
    return;
  }
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 }); // A4 at 72 dpi
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
  } else {
    await Print.printAsync({ uri });
  }
}
