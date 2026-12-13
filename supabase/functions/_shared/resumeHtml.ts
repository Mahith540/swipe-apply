// The tailored resume as a printable page (HTML), shared by the app's PDF export and the in-form upload.
// Kept free of app imports so it can be rendered and tested outside the app.

import type { ParsedResume } from './parseResume.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * A plain, single-column, ATS-friendly page: real text (not images), standard headings, no tables.
 * Skills the job asks for are set in bold so a recruiter's eye lands on them.
 */
/** Page margins in points (1 pt = 1/72 in): about 14 mm top and bottom, 15 mm at the sides. */
export const PAGE_MARGINS = { top: 40, bottom: 40, left: 42, right: 42 };

/**
 * `printerMargins`: the PDF maker applies PAGE_MARGINS itself (the iPhone/Android renderer ignores CSS page
 * margins), so the page sets none. Leave it off for a browser's print dialog, which does honour them.
 */
export function resumeHtml(r: ParsedResume, matched: string[], opts: { printerMargins?: boolean } = {}): string {
  const hot = new Set(matched.map((s) => s.toLowerCase()));
  const skill = (s: string) => (hot.has(s.toLowerCase()) ? `<b>${esc(s)}</b>` : esc(s));
  const contact = [r.email, r.phone, r.location, ...r.links.map((l) => l.url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))].filter(Boolean).map((x) => `<span>${esc(x!)}</span>`).join(' · ');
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
    .map((p) => `<div class="head"><b>${esc(p.name)}</b>${p.stack.length ? ` <span class="soft">| ${p.stack.map(skill).join(', ')}</span>` : ''}</div>${bullets(p.bullets)}`)
    .join('');

  const m = PAGE_MARGINS;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(r.name ?? 'Resume')}</title><style>
    @page { size: A4; margin: ${opts.printerMargins ? '0' : `${m.top}pt ${m.right}pt ${m.bottom}pt ${m.left}pt`}; }
    :root { color-scheme: light; }
    html { -webkit-text-size-adjust: 100%; background: #fff; }
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #111; background: #fff; font-size: 10.5pt; line-height: 1.35; margin: 0; }
    h1 { font-size: 20pt; margin: 0 0 2px; letter-spacing: -0.3px; }
    h2 { font-size: 10.5pt; text-transform: uppercase; letter-spacing: 1px; border-bottom: 1px solid #111; margin: 12px 0 5px; padding-bottom: 2px; }
    h2, .row, .head { break-after: avoid; page-break-after: avoid; }
    .row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-top: 5px; }
    .row b { flex: 1 1 auto; min-width: 0; }
    .row span { flex: 0 0 auto; color: #444; white-space: nowrap; }
    .head { margin-top: 5px; }
    .soft, .contact { color: #444; }
    .contact span { white-space: nowrap; }
    ul { margin: 3px 0 0 16px; padding: 0; } li { margin: 1px 0; break-inside: avoid; page-break-inside: avoid; }
  </style></head><body>
    <h1>${esc(r.name ?? '')}</h1><div class="contact">${contact}</div>
    ${section('Education', education)}
    ${section('Skills', skills)}
    ${section('Experience', experience)}
    ${section('Projects', projects)}
  </body></html>`;
}

