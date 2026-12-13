// Lever: read a posting's application form into the shared FormQuestion shape.
// Lever has no public questions API, but its apply page (jobs.lever.co/{board}/{id}/apply) is plain server-rendered
// HTML: the standard fields are ordinary inputs, and each block of custom questions ("card") carries its own
// definition as JSON in a hidden `cards[{id}][baseTemplate]` input. The page fields are named
// `cards[{id}][field{n}]`, n being the question's index in that JSON.

import type { FormQuestion, FormTarget, Role } from './applyForm.ts';

/** Board and posting id from a Lever URL (jobs.lever.co or the EU host). */
export function parseLeverUrl(url: string): FormTarget | null {
  const m = url.match(/\/\/(jobs(?:\.eu)?\.lever\.co)\/([^/?#]+)\/([0-9a-f]{8}-[0-9a-f-]{27})/i);
  return m ? { ats: 'lever', host: m[1].toLowerCase(), board: m[2], id: m[3] } : null;
}

export const leverFormUrl = (t: FormTarget) =>
  `https://${t.host ?? 'jobs.lever.co'}/${encodeURIComponent(t.board)}/${encodeURIComponent(t.id)}/apply`;

const decode = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const text = (h: string) => decode(h.replace(/<[^>]+>/g, ' ')).replace(/[✱*]/g, ' ').replace(/\s+/g, ' ').trim();

const STANDARD: Record<string, Role> = { name: 'full_name', email: 'email', phone: 'phone', location: 'location', org: 'company', resume: 'resume', comments: 'comments' };

function roleOf(name: string): Role | undefined {
  if (STANDARD[name]) return STANDARD[name];
  const url = name.match(/^urls\[(.+)\]$/);
  if (url) {
    const k = url[1].toLowerCase();
    return k.includes('linkedin') ? 'linkedin' : k.includes('github') ? 'github' : /portfolio|website/.test(k) ? 'portfolio' : 'link';
  }
  if (/^eeo\[/.test(name)) return 'eeo';
  return undefined;
}

interface LeverCardField {
  type: string;
  text: string;
  required?: boolean;
  options?: { text: string }[];
}

/** Every question on a Lever apply page, in page order: standard fields first, then each card's questions. */
export function leverQuestions(html: string): FormQuestion[] {
  const out: FormQuestion[] = [];
  // Standard fields: <li class="application-question …"><label><div class="application-label">Full name<span
  // class="required">✱</span></div><div class="application-field"><input name="name" required>…
  for (const chunk of html.split(/<li class="application-question/).slice(1)) {
    const li = chunk.slice(0, chunk.indexOf('</li>') >= 0 ? chunk.indexOf('</li>') : undefined);
    const ctl = li.match(/<(input|select|textarea)\b([^>]*?)\bname="([^"]+)"([^>]*)>/i);
    if (!ctl) continue;
    const [, tag, pre, name, post] = ctl;
    const attrs = pre + post;
    if (name.startsWith('cards[') || /type="hidden"/i.test(attrs)) continue;
    const labelHtml = li.match(/class="application-label[^"]*">([\s\S]*?)<\/div>/i)?.[1] ?? '';
    const role = roleOf(name);
    const options = tag.toLowerCase() === 'select'
      ? [...li.matchAll(/<option[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi)].filter((o) => o[1] !== '').map((o) => text(o[2]))
      : undefined;
    out.push({
      name,
      label: text(labelHtml) || name,
      required: /\brequired\b/i.test(attrs) || /class="required"/.test(labelHtml),
      kind: role === 'resume' || /type="file"/i.test(attrs) ? 'file'
        : role === 'location' ? 'location'
        : tag.toLowerCase() === 'textarea' ? 'textarea'
        : tag.toLowerCase() === 'select' ? 'select'
        : 'text',
      options,
      role,
    });
  }
  // Custom questions, from each card's own definition.
  for (const m of html.matchAll(/<input\b[^>]*\bvalue="([^"]*)"[^>]*\bname="cards\[([^\]]+)\]\[baseTemplate\]"/gi)) {
    let fields: LeverCardField[] = [];
    try {
      fields = JSON.parse(decode(m[1])).fields ?? [];
    } catch {
      continue;
    }
    fields.forEach((f, i) => {
      const kind: FormQuestion['kind'] =
        f.type === 'textarea' ? 'textarea'
        : f.type === 'multiple-choice' || f.type === 'dropdown' ? 'select'
        : f.type === 'multiple-select' ? 'multiselect'
        : f.type === 'file-upload' ? 'file'
        : 'text';
      out.push({
        name: `cards[${m[2]}][field${i}]`,
        label: f.text.replace(/\s+/g, ' ').trim(),
        required: !!f.required,
        kind,
        options: f.options?.map((o) => o.text),
      });
    });
  }
  return out;
}
