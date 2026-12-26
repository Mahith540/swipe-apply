// Who may see the student's details. The in-app form is a real browser: a link on it can lead anywhere, and any
// page it shows can run its own code and send us messages. So before a resume or an answer goes into a page, the
// app checks here that the page is one we expect, and it never trusts what a page says about itself: the address
// comes from the browser, not from the page's message.

import type { PageField, PageMessage } from './pageFill.ts';

/** Sites that host application forms for many companies. */
const FORM_HOSTS = ['greenhouse.io', 'lever.co', 'ashbyhq.com', 'kula.ai', 'smartrecruiters.com'];

/** The page's host, if it is a web page over https. */
export function pageHost(url: string | null | undefined): string | null {
  const m = String(url ?? '').match(/^https:\/\/([^/?#\\\s]+)/i);
  if (!m || m[1].includes('@')) return null; // https://good.example@evil.example
  const host = m[1].replace(/:\d+$/, '').toLowerCase();
  return /^[a-z0-9.-]+$/.test(host) ? host : null;
}

const within = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

/**
 * May this page be filled without asking? Yes on the known form hosts and on the job's own site. A job listed on a
 * job site (`listed`) opens there first, and that site's own forms (sign up, newsletter) are not the application.
 */
export function mayFill(url: string | null | undefined, job: { apply_url: string; listed?: boolean }): boolean {
  const host = pageHost(url);
  if (!host) return false;
  if (FORM_HOSTS.some((s) => within(host, s))) return true;
  const own = job.listed ? null : pageHost(job.apply_url);
  return !!own && within(host, own.replace(/^www\./, ''));
}

/** Runs `script` only if the page is still on `host`: it may have moved on while we were writing answers. */
export const onlyAt = (host: string, script: string) => `if (window.location.hostname === ${JSON.stringify(host)}) {\n${script}\n}\ntrue;`;

const MAX_MESSAGE = 300_000;
const KINDS = ['text', 'textarea', 'file', 'select', 'radio', 'checkbox'];
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '');
const strs = (x: unknown, count: number, max: number) =>
  Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string').slice(0, count).map((s) => s.slice(0, max)) : [];

/** A page's message, checked and trimmed to what we know how to handle; null for anything else. */
export function readPageMessage(data: string): PageMessage | null {
  if (data.length > MAX_MESSAGE) return null;
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(data);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  if (m.type === 'submitted') return { type: 'submitted' };
  if (m.type === 'error') return { type: 'error', message: str(m.message, 200) || 'The form had a problem.' };
  if (m.type === 'filled') return { type: 'filled', filled: strs(m.filled, 300, 200), missed: strs(m.missed, 300, 200) };
  if (m.type !== 'questions' || !Array.isArray(m.fields)) return null;
  const fields: PageField[] = [];
  for (const f of m.fields.slice(0, 200) as Record<string, unknown>[]) {
    if (!f || typeof f !== 'object' || !/^f\d{1,6}$/.test(String(f.key)) || !KINDS.includes(String(f.kind))) continue;
    fields.push({
      key: String(f.key),
      kind: f.kind as PageField['kind'],
      label: str(f.label, 500),
      type: str(f.type, 40),
      name: str(f.name, 200),
      autocomplete: str(f.autocomplete, 100),
      options: Array.isArray(f.options) ? strs(f.options, 400, 300) : undefined,
      required: f.required === true,
    });
  }
  return { type: 'questions', fields };
}
