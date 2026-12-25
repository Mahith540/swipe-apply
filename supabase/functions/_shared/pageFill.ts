// Autofill for forms we can't read ahead of time (Kula, SmartRecruiters…): the job post opens in the app, the
// student taps the site's own Apply button, and when an application form appears this script reads its fields
// by their labels and sends them to the app. The app answers them with the same planner as every other form
// (planAnswers) and sends the answers back to be typed in. The student reviews and taps the form's own Submit.
//
// Like the other fillers it never clicks Apply or Submit, never touches a captcha, and leaves consent and
// demographic questions alone (the plan gives them no value).

import type { FieldKind, FillItem, FormQuestion, Role } from './applyForm.ts';
import type { FillFile, FillMessage } from './greenhouseFill.ts';

/** One field (or radio / checkbox group) as the page script found it. `key` is how it finds it again. */
export interface PageField {
  key: string;
  label: string;
  kind: 'text' | 'textarea' | 'file' | 'select' | 'radio' | 'checkbox';
  /** The input's own type (email, tel, url…), name and autocomplete hint, which often say more than the label. */
  type?: string;
  name?: string;
  autocomplete?: string;
  options?: string[];
  required: boolean;
}

export type PageMessage = FillMessage | { type: 'questions'; fields: PageField[] };

// Education and work history blocks ("Institution", "Degree", dates…): search boxes and date pickers that the
// site's own "autofill from resume" fills better than we can. Left to the student and the site.
const HISTORY_NAME = /\b(education|experience|employment|work_?history)\b|\beducation\[|\bexperience\[/i;
const HISTORY_LABEL = /^(start|end) date$|^(institution|discipline|industry|title|company|summary)$/i;

const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*\*\s*$/, '').replace(/\s*\(required\)\s*$/i, '').trim();

/** What a field is, from its input type, name and label. */
export function pageRole(f: PageField): Role | undefined {
  const label = clean(f.label).toLowerCase();
  const hint = `${f.name ?? ''} ${f.autocomplete ?? ''}`.toLowerCase();
  if (f.kind === 'file') return /cover/.test(label + hint) ? 'cover_letter' : /resume|cv\b|curriculum|upload|autofill/.test(label + hint) || !label ? 'resume' : undefined;
  if (f.kind !== 'text') return undefined;
  if (f.type === 'email' || /\be-?mail\b/.test(label) || /email/.test(hint)) return 'email';
  if (f.type === 'tel' || /\b(phone|mobile|contact number|whatsapp)\b/.test(label) || /\btel\b|phone/.test(hint)) return 'phone';
  if (/first[ _-]?name|given[ _-]?name/.test(label + ' ' + hint)) return 'first_name';
  if (/last[ _-]?name|family[ _-]?name|surname/.test(label + ' ' + hint)) return 'last_name';
  if (/^(full )?name$|^your name$/.test(label) || /^name$|\bfull_?name\b/.test(f.name ?? '')) return 'full_name';
  if (/linkedin/.test(label + hint)) return 'linkedin';
  if (/github/.test(label + hint)) return 'github';
  if (/^(portfolio|website|personal (website|site))/.test(label)) return 'portfolio';
  if (/^(current )?(city|location)$|^where are you (based|located)/.test(label)) return 'location';
  return undefined;
}

/** The page's fields as form questions for planAnswers; history blocks are left out. */
export function pageQuestions(fields: PageField[]): FormQuestion[] {
  const out: FormQuestion[] = [];
  for (const f of fields) {
    const label = clean(f.label);
    if (HISTORY_NAME.test(f.name ?? '') || HISTORY_LABEL.test(label)) continue;
    const role = pageRole(f);
    if (!label && !role) continue;
    const kind: FieldKind =
      f.kind === 'radio' || f.kind === 'select' ? 'select' : f.kind === 'checkbox' ? 'multiselect' : f.kind === 'file' ? 'file' : f.kind === 'textarea' ? 'textarea' : 'text';
    out.push({ name: f.key, label: label || role || '', required: f.required, kind, options: f.options?.length ? f.options : undefined, role });
  }
  return out;
}

/** The call that types the plan into the page. Only fields with something to put in them are sent. */
export function pageFillCall(items: FillItem[], file: FillFile | null): string {
  const slim = items
    .filter((i) => i.value != null || i.role === 'resume')
    .map((i) => ({ key: i.name, kind: i.kind, role: i.role ?? null, value: i.value }));
  return `window.__swipeApplyPageFill && window.__swipeApplyPageFill(${JSON.stringify(slim)}, ${JSON.stringify(file)});\ntrue;`;
}

/** Injected on every page the job link leads to: watches for an application form and reads it. */
export const PAGE_SCAN_SCRIPT = String.raw`
(function () {
  if (window.__swipeApplyScan) return; // once per page
  window.__swipeApplyScan = true;
  var post = function (m) {
    var s = JSON.stringify(m);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
    window.__swipeApplyLast = m;
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var text = function (el) { return String((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim(); };
  var norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); };
  var CONTROLS = 'input, textarea, select';
  var shown = function (el) {
    if (el.type === 'file') return true; // file inputs are usually hidden behind a styled button
    var r = el.getBoundingClientRect();
    return el.offsetParent !== null && r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  var usable = function (el) {
    var t = (el.type || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image', 'password', 'search'].indexOf(t) >= 0) return false;
    if (/recaptcha|captcha|hcaptcha/i.test(el.name + ' ' + el.id)) return false;
    if (el.closest('header, nav, footer')) return false;
    return shown(el);
  };
  var byId = function (id) { try { return id && document.getElementById(id); } catch (e) { return null; } };
  var ownLabel = function (el) {
    var l = el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
    if (l && text(l)) return text(l);
    l = el.closest('label');
    if (l && text(l)) return text(l);
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
    var by = el.getAttribute('aria-labelledby');
    if (by) { var t = by.split(/\s+/).map(function (x) { return text(byId(x)); }).join(' ').trim(); if (t) return t; }
    return '';
  };
  // The question's wording: the nearest box around the field(s) that holds no other field, minus option labels.
  var boxLabel = function (els, optionTexts) {
    var p = els[0].parentElement, best = '';
    for (var k = 0; p && k < 6; k++, p = p.parentElement) {
      var inside = Array.prototype.filter.call(p.querySelectorAll(CONTROLS), usable);
      if (inside.some(function (x) { return els.indexOf(x) < 0; })) break;
      var lines = String(p.innerText || '').split('\n').map(function (s) { return s.trim(); }).filter(function (s) {
        return s && optionTexts.indexOf(norm(s)) < 0 && !/^(upload file|drag and drop|supported files|or$|browse)/i.test(s);
      });
      if (lines.length) best = lines.join(' ').slice(0, 300);
      if (best) break;
    }
    return best;
  };
  var placeholder = function (el) { return String(el.placeholder || '').replace(/^(enter|search|select|add|type)\s+(your\s+)?/i, ''); };
  var seq = 0;
  var keyOf = function (el) {
    if (!el.getAttribute('data-swipe-key')) el.setAttribute('data-swipe-key', 'f' + (++seq));
    return el.getAttribute('data-swipe-key');
  };
  var isRequired = function (els, label) {
    return els.some(function (e) { return e.required || e.getAttribute('aria-required') === 'true'; }) || /\*\s*$/.test(label);
  };

  var scan = function () {
    var els = Array.prototype.filter.call(document.querySelectorAll(CONTROLS), usable);
    var fields = [], groups = {};
    els.forEach(function (el) {
      var t = (el.type || '').toLowerCase();
      if (t === 'radio' || t === 'checkbox') {
        var g = el.name || el.id;
        (groups[g] = groups[g] || []).push(el);
        if (groups[g].length > 1) return;
        fields.push({ group: g });
        return;
      }
      var kind = el.tagName === 'TEXTAREA' ? 'textarea' : el.tagName === 'SELECT' ? 'select' : t === 'file' ? 'file' : 'text';
      var options = kind === 'select' ? Array.prototype.filter.call(el.options, function (o) { return o.value; }).map(function (o) { return text(o); }) : undefined;
      var label = ownLabel(el) || boxLabel([el], []) || placeholder(el);
      fields.push({ key: keyOf(el), label: label, kind: kind, type: t, name: el.name || el.id || '', autocomplete: el.getAttribute('autocomplete') || '', options: options, required: isRequired([el], label) });
    });
    return fields.map(function (f) {
      if (!f.group) return f;
      var g = groups[f.group];
      var opts = g.map(function (e) { return ownLabel(e) || e.value; });
      var kind = g[0].type === 'radio' ? 'radio' : 'checkbox';
      var label = g.length === 1 && kind === 'checkbox' ? (ownLabel(g[0]) || boxLabel(g, [])) : boxLabel(g, opts.map(norm));
      g.forEach(function (e) { keyOf(e); });
      return { key: keyOf(g[0]), label: label, kind: kind, name: f.group, options: g.length === 1 ? undefined : opts, required: isRequired(g, label) };
    });
  };
  // An application form: a few fields, one of them an email box or a file upload.
  var isForm = function (fields) {
    var typed = fields.filter(function (f) { return f.kind !== 'file'; }).length;
    return typed >= 3 && fields.some(function (f) { return f.type === 'email' || /e-?mail/i.test(f.label) || f.kind === 'file'; });
  };

  var lastSig = '';
  var tick = function () {
    try {
      var fields = scan();
      if (!isForm(fields)) return;
      try { sessionStorage.setItem('swipeApplyForm', '1'); } catch (e) {}
      var sig = fields.map(function (f) { return f.key; }).join(',');
      if (sig === lastSig) return;
      lastSig = sig;
      post({ type: 'questions', fields: fields });
    } catch (e) { /* keep watching */ }
  };
  setInterval(tick, 1200);
  setTimeout(tick, 300);

  // Thank-you page, once we've seen a form in this tab.
  var sent = false;
  setInterval(function () {
    if (sent) return;
    var seen = false;
    try { seen = sessionStorage.getItem('swipeApplyForm') === '1'; } catch (e) {}
    if (!seen) return;
    var body = document.body ? document.body.innerText.slice(0, 4000) : '';
    if (/thank(s| you) for (applying|your application|your interest)|application (has been |was )?(successfully )?(submitted|received|sent)|successfully applied|we('|’)ve received your application/i.test(body)) {
      sent = true;
      post({ type: 'submitted' });
    }
  }, 1000);

  /* ---------------- filling ---------------- */
  var setValue = function (el, v) {
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('blur'));
  };
  var best = function (els, want, label) {
    want = norm(want);
    if (!want) return null;
    var lab = function (o) { return norm(label(o)); };
    return els.find(function (o) { return lab(o) === want; })
      || els.find(function (o) { return lab(o).indexOf(want) === 0; })
      || els.find(function (o) { return want.length > 1 && lab(o).indexOf(want) >= 0; })
      || null;
  };
  var attach = function (el, file) {
    var bin = atob(file.base64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var dt = new DataTransfer();
    dt.items.add(new File([bytes], file.name, { type: file.type }));
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return !!(el.files && el.files.length);
  };
  // Phone boxes with their own country picker (+91 shown beside them) want the number without the code.
  var phoneFor = function (el, v) {
    var digits = String(v).replace(/[^\d+]/g, '');
    if (!/^(\+?91)\d{10}$/.test(digits)) return v;
    for (var p = el.parentElement, k = 0; p && k < 4; p = p.parentElement, k++) {
      if (/\+\s?91\b/.test(text(p)) || p.querySelector('select, [role="combobox"], [class*="country" i], [class*="flag" i]')) return digits.slice(-10);
    }
    return v;
  };
  // Boxes that format what's typed ("98765 43210") still hold the same answer.
  var same = function (el, v) {
    if (el.value === v) return true;
    var d = function (x) { return String(x).replace(/\D/g, ''); };
    return (el.type === 'tel' || el.type === 'number') && d(v) !== '' && d(el.value) === d(v);
  };
  var find = function (key) { return document.querySelector('[data-swipe-key="' + key + '"]'); };
  var group = function (el) {
    if (!el.name) return [el];
    return Array.prototype.filter.call(document.getElementsByName(el.name), function (x) { return x.type === el.type; });
  };
  var fillOne = function (it, file) {
    var el = find(it.key);
    if (!el) return false;
    if (it.kind === 'file') return it.role === 'resume' && !!file && attach(el, file);
    if (it.kind === 'select' || it.kind === 'multiselect') {
      if (el.tagName === 'SELECT') {
        var o = best(Array.prototype.filter.call(el.options, function (x) { return x.value; }), it.value, text);
        if (!o) return false;
        setValue(el, o.value);
        return true;
      }
      var b = best(group(el), it.value, function (x) { return ownLabel(x) || x.value; });
      if (!b) return false;
      if (!b.checked) b.click();
      return b.checked;
    }
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
    var v = it.role === 'phone' ? phoneFor(el, it.value) : it.value;
    el.focus();
    setValue(el, v);
    return same(el, v);
  };

  window.__swipeApplyPageFill = async function (items, file) {
    var filled = [], missed = [];
    try {
      // The resume first: some sites read it and fill name, email… themselves. Our answers then win.
      var files = items.filter(function (it) { return it.kind === 'file'; });
      var rest = items.filter(function (it) { return it.kind !== 'file' && it.value != null; });
      for (var i = 0; i < files.length; i++) (fillOne(files[i], file) ? filled : missed).push(files[i].key);
      if (files.length && file) await sleep(2500);
      for (var j = 0; j < rest.length; j++) {
        var ok = false;
        try { ok = fillOne(rest[j], file); } catch (e) { ok = false; }
        (ok ? filled : missed).push(rest[j].key);
        await sleep(60);
      }
      // A resume reader may land after we typed: put back anything it changed.
      await sleep(1500);
      rest.forEach(function (it) {
        if ((it.kind !== 'text' && it.kind !== 'textarea') || filled.indexOf(it.key) < 0) return;
        var el = find(it.key), v = it.role === 'phone' && el ? phoneFor(el, it.value) : it.value;
        if (el && !same(el, v)) setValue(el, v);
      });
      var first = missed[0] && find(missed[0]);
      if (first && first.scrollIntoView) first.scrollIntoView({ block: 'center' });
      post({ type: 'filled', filled: filled, missed: missed });
    } catch (e) {
      post({ type: 'error', message: String((e && e.message) || e) });
    }
  };
})();
true;`;
