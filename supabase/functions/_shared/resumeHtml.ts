// The tailored resume as a printable page (HTML), shared by the app's PDF export and the in-form upload.
// Kept free of app imports so it can be rendered and tested outside the app.
//
// The look is the classic one-page student resume most Indian (and US) students already use: serif type,
// small-caps section rules, the organisation and dates on one line with the role in italics below. It keeps
// every line the student wrote, in their section order; tailoring only reorders and bolds.

import type { ParsedResume } from './parseResume.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Page margins in points (1 pt = 1/72 in): about 11 mm top and bottom, 13 mm at the sides. */
export const PAGE_MARGINS = { top: 30, bottom: 30, left: 36, right: 36 };

const DEFAULT_TITLES: Record<string, string> = {
  summary: 'Summary',
  skills: 'Skills',
  education: 'Education',
  experience: 'Experience',
  projects: 'Projects',
  certifications: 'Certifications',
  leadership: 'Leadership & Activities',
  coursework: 'Coursework',
  publications: 'Publications',
  other: 'Other',
};

/**
 * `printerMargins`: the PDF maker applies PAGE_MARGINS itself (the iPhone renderer ignores CSS page margins),
 * so the page sets none. Leave it off for a browser's print dialog or Android, which honour them.
 */
const PAGE_W = 595 - PAGE_MARGINS.left - PAGE_MARGINS.right; // printable A4 width, pt
const PAGE_H = 842 - PAGE_MARGINS.top - PAGE_MARGINS.bottom; // printable A4 height, pt

/**
 * One page, always. The iPhone's PDF maker clips anything past the first page instead of starting a
 * second, so a long resume lost its last section (often Certifications). Before printing, this steps the
 * type down (to 78% at most, about 7.8 pt) until the page fits; if even that is not enough the page is left at full
 * size so the browser can paginate where it does.
 */
const FIT_SCRIPT = `(function(){try{var b=document.body,r=document.documentElement,lim=${PAGE_H}*4/3*0.98,f=1;
while(b.scrollHeight>lim&&f>0.79){f=Math.round((f-0.02)*100)/100;r.style.setProperty('--f',f);}
if(b.scrollHeight>lim)r.style.setProperty('--f',1);}catch(e){}})();`;

const SMALL_WORDS = new Set(['and', 'of', 'the', 'in', 'for', 'to', 'on', 'at', 'a', 'an', '&']);
/**
 * Headings in one style whatever the resume wrote: "TECHNICAL SKILLS" and "Technical skills" both print as
 * "Technical Skills" in small capitals. Short all-capital words that are names (AI, ML, IIT) stay as they are.
 */
export function headingCase(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim().replace(/:$/, '');
  return t
    .split(' ')
    .map((w, i) => {
      const lower = w.toLowerCase();
      if (i > 0 && SMALL_WORDS.has(lower)) return lower;
      if (/^[A-Z]{2,3}s?$/.test(w) && !/^(AND|OF|THE|FOR)$/.test(w) && t !== t.toUpperCase()) return w;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function resumeHtml(r: ParsedResume, matched: string[], opts: { printerMargins?: boolean } = {}): string {
  // Bold the skills this job asks for wherever they appear, in one pass so tags never nest.
  const hotRe = matched.length
    ? new RegExp(`(^|[^\\w.+#-])(${[...matched].sort((a, b) => b.length - a.length).map((s) => reEsc(esc(s))).join('|')})(?![\\w+#-]|\\.\\w)`, 'gi')
    : null;
  const hi = (s: string | null | undefined) => (s ? (hotRe ? esc(s).replace(hotRe, '$1<b>$2</b>') : esc(s)) : '');
  // "Label: rest" items (achievements, course lines) get the label set off, as most resumes do.
  const labelled = (s: string) => {
    const m = s.match(/^([^:]{2,90}):\s+(.+)$/);
    return m ? `<span class="lab">${esc(m[1])}:</span> ${hi(m[2])}` : hi(s);
  };
  const bullets = (xs: string[], fmt: (s: string) => string = hi) => (xs.length ? `<ul>${xs.map((b) => `<li>${fmt(b)}</li>`).join('')}</ul>` : '');
  const row = (left: string, right: string, cls = '') =>
    left || right ? `<div class="row ${cls}"><div class="l">${left}</div>${right ? `<div class="r">${right}</div>` : ''}</div>` : '';

  // Header: name and profile links on the left, where-and-how-to-reach on the right.
  const linkLabel = (l: { label: string }) => (l.label === 'Website' ? 'Portfolio' : l.label);
  const bare = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  const profileLinks = r.links.filter((l) => l.label !== 'Website');
  const otherLinks = r.links.filter((l) => l.label === 'Website');
  const left = profileLinks.map((l) => `<div>${esc(linkLabel(l))}: <u>${esc(bare(l.url))}</u></div>`).join('');
  const right = [
    [r.location, r.phone].filter(Boolean).map((x) => esc(x!)).join(' | '),
    r.email ? `Email: <u>${esc(r.email)}</u>` : '',
    ...otherLinks.map((l) => `${esc(linkLabel(l))}: <u>${esc(bare(l.url))}</u>`),
  ]
    .filter(Boolean)
    .map((x) => `<div>${x}</div>`)
    .join('');

  const body: Record<string, string> = {};
  body.skills = r.skillGroups.length
    ? `<div class="skills">${r.skillGroups
        .map((g) => `<div class="sl">${g.label ? `${esc(g.label)}:` : ''}</div><div>${hi(g.text ?? g.items.join(', '))}</div>`)
        .join('')}</div>`
    : r.skills.length
      ? `<div>${hi(r.skills.join(', '))}</div>`
      : '';
  body.education = r.education
    .map((e) => {
      const degree = [e.degree, e.gpa ? `${e.gpa.includes('%') ? 'Percentage' : 'CGPA'}: ${e.gpa}` : null].filter(Boolean).join('; ');
      const dates = e.dates ?? (e.gradYear ? String(e.gradYear) : '');
      return `<div class="entry">${row(`<span class="org">${esc(e.school || e.degree || '')}</span>`, esc(e.location ?? (e.school ? '' : dates)))}
        ${row(e.school ? `<i>${esc(degree)}</i>` : '', e.school ? `<i>${esc(dates)}</i>` : '', 'sub')}
        ${(e.details ?? []).map((d) => `<div class="detail">${labelled(d)}</div>`).join('')}</div>`;
    })
    .join('');
  body.experience = r.experience
    .map((e) => {
      const dates = [e.dates, e.duration].filter(Boolean).join(' ');
      return `<div class="entry">${row(`<span class="org">${esc(e.company)}</span>`, esc(dates))}
        ${row(e.title ? `<i>${esc(e.title)}</i>` : '', e.location ? `<i>${esc(e.location)}</i>` : '', 'sub')}
        ${bullets(e.bullets)}</div>`;
    })
    .join('');
  body.projects = r.projects
    .map((p) => {
      const stack = p.stackText ?? p.stack.join(', ');
      const right = [p.note ? `<b>${esc(p.note)}</b>` : '', p.dates ? esc(p.dates) : ''].filter(Boolean).join(' · ');
      return `<div class="entry">${row(`<span class="org">${esc(p.name)}</span>`, right)}
        ${stack ? `<div class="sub"><i>${hi(stack)}</i></div>` : ''}
        ${bullets(p.bullets)}</div>`;
    })
    .join('');
  for (const x of r.extras ?? []) {
    body[x.section] = x.section === 'summary' ? `<p class="summary">${hi(x.items.join(' '))}</p>` : bullets(x.items, labelled);
  }

  // The student's section order; anything without a heading on their resume goes where most resumes put it.
  const order = [...r.sections];
  for (const k of ['summary', 'education', 'skills', 'experience', 'projects', ...(r.extras ?? []).map((x) => x.section)]) {
    if (!order.includes(k)) order.push(k);
  }
  const title = (k: string) =>
    headingCase(r.headings?.[k] ?? (r.extras ?? []).find((x) => x.section === k)?.title ?? DEFAULT_TITLES[k] ?? k);
  const sections = order
    .filter((k, i) => body[k] && order.indexOf(k) === i)
    .map((k) => `<section><h2>${esc(title(k))}</h2>${body[k]}</section>`)
    .join('');

  const m = PAGE_MARGINS;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(r.name ?? 'Resume')}</title><style>
    @page { size: A4; margin: ${opts.printerMargins ? '0' : `${m.top}pt ${m.right}pt ${m.bottom}pt ${m.left}pt`}; }
    :root { color-scheme: light; --f: 1; }
    html { -webkit-text-size-adjust: 100%; background: #fff; }
    body { font-family: Charter, 'Bitstream Charter', 'Palatino Linotype', Palatino, Georgia, 'Times New Roman', serif;
      color: #111; background: #fff; font-size: calc(10pt * var(--f)); line-height: 1.25; margin: 0; width: ${PAGE_W}pt; }
    .accent, .org, h1, h2, .sl, .lab { color: #2b2f8f; }
    header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
    header .r { text-align: right; }
    h1 { font-size: calc(20pt * var(--f)); font-weight: 700; margin: 0 0 1px; letter-spacing: 0.2px; }
    u { text-decoration: underline; text-underline-offset: 1.5px; text-decoration-thickness: 0.5px; }
    h2 { font-size: calc(12pt * var(--f)); font-weight: 400; font-variant: small-caps; letter-spacing: 0.4px;
      border-bottom: 0.8px solid #111; margin: 8px 0 3px; padding-bottom: 1px; break-after: avoid; page-break-after: avoid; }
    .entry { margin-top: 3px; }
    .row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; break-after: avoid; page-break-after: avoid; }
    .row .l { flex: 1 1 auto; min-width: 0; }
    .row .r { flex: 0 0 auto; white-space: nowrap; text-align: right; }
    .org { font-weight: 700; }
    .sub { font-size: calc(9.6pt * var(--f)); }
    .detail { font-size: calc(9.4pt * var(--f)); font-style: italic; }
    .detail .lab { font-weight: 700; color: #111; }
    .skills { display: grid; grid-template-columns: max-content 1fr; column-gap: 14px; row-gap: 1px; }
    .sl { font-weight: 700; }
    ul { margin: 1px 0 0 13px; padding: 0; }
    li { margin: 0.5px 0; padding-left: 1px; break-inside: avoid; page-break-inside: avoid; }
    li .lab { font-weight: 700; }
    .summary { margin: 0; }
  </style></head><body>
    <header><div class="l"><h1>${esc(r.name ?? '')}</h1>${left}</div><div class="r">${right}</div></header>
    ${sections}
    <script>${FIT_SCRIPT}</script>
  </body></html>`;
}
