// Autofill, part 2, for Lever and Ashby (Greenhouse has its own, greenhouseFill.ts): the script the app injects
// into the real application form inside the in-app browser. It attaches the tailored resume, types and picks
// the planned answers the way a person would, reports what it filled, and notices the thank-you page.
// It never clicks Submit, never touches a captcha, and leaves consent and demographic questions alone (the
// plan gives them no value).
//
// Kept as plain ES2017 source in a string: it runs in the web page, not in the app's bundle.

import type { Ats, FillItem } from './applyForm.ts';
import { buildFillScript as buildGreenhouseFillScript, type FillFile } from './greenhouseFill.ts';

export type { FillFile, FillMessage } from './greenhouseFill.ts';

const PAGE_SCRIPT = String.raw`
(function (ats, items, file) {
  if (window.__swipeApplyFill) return; // once per page
  window.__swipeApplyFill = true;
  var post = function (m) {
    var s = JSON.stringify(m);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
    else if (window.parent !== window) window.parent.postMessage(s, '*');
    window.__swipeApplyLast = m;
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var until = async function (test, ms) {
    var end = Date.now() + ms;
    while (Date.now() < end) { var v = test(); if (v) return v; await sleep(150); }
    return test();
  };
  var norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); };
  var best = function (els, text, label) {
    var want = norm(text);
    if (!want) return null;
    var lab = function (o) { return norm(label(o)); };
    return els.find(function (o) { return lab(o) === want; })
      || els.find(function (o) { return lab(o).indexOf(want) === 0; })
      || els.find(function (o) { return lab(o).indexOf(want) >= 0; })
      || null;
  };
  var setValue = function (el, v) {
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  var leave = function (el) {
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('blur'));
  };
  var press = function (el) {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    el.click();
  };
  var labelOf = function (input) {
    var l = input.id && document.querySelector('label[for="' + CSS.escape(input.id) + '"]');
    return (l && l.textContent) || input.value || (input.parentElement && input.parentElement.textContent) || '';
  };
  var attach = function (el) {
    var bin = atob(file.base64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var dt = new DataTransfer();
    dt.items.add(new File([bytes], file.name, { type: file.type }));
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  // Tick the radio / checkbox whose label means the answer.
  var tick = function (inputs, value) {
    var b = best(inputs, value, labelOf);
    if (!b) return false;
    if (!b.checked) b.click();
    return b.checked;
  };
  var visible = function (sel) {
    var el = document.querySelector(sel);
    return !!el && getComputedStyle(el).display !== 'none' && el.offsetParent !== null;
  };

  /* ---------------- Lever: plain server-rendered HTML with jQuery behaviour ---------------- */
  var lever = {
    ready: function () { return !!document.getElementsByName('name')[0] && !!window.jQuery; },
    confirmed: function () {
      return /\/thanks\b/.test(location.pathname) || /application submitted|thank you for applying|we('|’)ve received your application/i.test(document.body ? document.body.innerText.slice(0, 3000) : '');
    },
    find: function (it) {
      if (it.role === 'resume') return document.getElementById('resume-upload-input') || document.getElementsByName('resume')[0];
      if (it.role === 'location') return document.getElementById('location-input') || document.getElementsByName('location')[0];
      return document.getElementsByName(it.name)[0];
    },
    // Lever reads an attached resume and fills name, email, phone… from it, but only into fields nobody has
    // touched. So the resume goes first; our answers then overwrite whatever it guessed.
    file: async function (el) {
      attach(el);
      await until(function () { return visible('.resume-upload-success') || visible('.resume-upload-failure'); }, 25000);
      return !!(el.files && el.files.length); // the file itself is sent with the form either way
    },
    location: async function (el, value) {
      var city = value.split(',')[0].trim();
      el.focus();
      setValue(el, city);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: city.slice(-1), bubbles: true }));
      var opts = await until(function () { var o = Array.prototype.slice.call(document.querySelectorAll('.dropdown-location')); return o.length ? o : null; }, 8000);
      var pick = opts && (best(opts, value, function (o) { return o.textContent; }) || best(opts, city, function (o) { return o.textContent; }));
      if (!pick) { setValue(el, ''); return false; }
      pick.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await sleep(100);
      return !!document.getElementById('selected-location') && !!document.getElementById('selected-location').value;
    },
    choice: async function (it) {
      var els = Array.prototype.slice.call(document.getElementsByName(it.name));
      if (!els.length) return null;
      if (els[0].tagName === 'SELECT') {
        var o = best(Array.prototype.slice.call(els[0].options).filter(function (x) { return x.value; }), it.value, function (x) { return x.text; });
        if (!o) return false;
        setValue(els[0], o.value);
        return true;
      }
      return tick(els.filter(function (x) { return x.type === 'radio' || x.type === 'checkbox'; }), it.value);
    },
  };

  /* ---------------- Ashby: a React app; each field sits in [data-field-path] ---------------- */
  var ashby = {
    ready: function () { return !!document.querySelector('[data-field-path]') && !!document.getElementById('_systemfield_name'); },
    confirmed: function () {
      return /thank you for applying|successfully submitted|application (was |has been )?(successfully )?(submitted|received)/i.test(document.body ? document.body.innerText.slice(0, 3000) : '');
    },
    box: function (name) { return document.querySelector('[data-field-path="' + CSS.escape(name) + '"]'); },
    find: function (it) { return document.getElementById(it.name) || ashby.box(it.name); },
    file: async function (el) {
      attach(el);
      var box = ashby.box(el.id) || el.parentElement;
      // The name shows as soon as the file is picked; the upload itself can still fail (Ashby then shows a
      // "<file> failed to upload" notice). Give it a few seconds to say so.
      var failed = function () { return /failed to upload/i.test(document.body.innerText); };
      if (!(await until(function () { return failed() || (box && box.innerText.indexOf(file.name) >= 0); }, 25000))) return false;
      await until(failed, 4000);
      return !failed() && box.innerText.indexOf(file.name) >= 0;
    },
    // Ashby's type-ahead boxes: type, wait for the list, tap the option.
    combo: async function (input, value, search) {
      input.focus();
      press(input);
      setValue(input, search || value);
      var opts = await until(function () { var o = Array.prototype.slice.call(document.querySelectorAll('[role="option"]')); return o.length ? o : null; }, 8000);
      var pick = opts && (best(opts, value, function (o) { return o.textContent; }) || (search && best(opts, search, function (o) { return o.textContent; })));
      if (!pick) { setValue(input, ''); leave(input); return false; }
      press(pick);
      await sleep(150);
      return norm(input.value) === norm(pick.textContent) || !!input.value;
    },
    location: async function (el, value) {
      var input = (ashby.box('_systemfield_location') || el).querySelector('input[role="combobox"]') || el;
      return ashby.combo(input, value, value.split(',')[0].trim());
    },
    choice: async function (it) {
      var box = ashby.box(it.name);
      if (!box) return null;
      if (it.kind === 'boolean') {
        var btn = box.querySelector('button[data-option="' + (/^y/i.test(it.value) ? 'yes' : 'no') + '"]');
        if (!btn) return false;
        if (btn.getAttribute('aria-pressed') !== 'true') btn.click();
        await sleep(60);
        return btn.getAttribute('aria-pressed') === 'true';
      }
      var combo = box.querySelector('input[role="combobox"]');
      if (combo) return ashby.combo(combo, it.value);
      return tick(Array.prototype.slice.call(box.querySelectorAll('input[type="radio"], input[type="checkbox"]')), it.value);
    },
  };

  var A = ats === 'lever' ? lever : ashby;

  var fill = async function (it) {
    var el = A.find(it);
    if (!el) return false;
    if (it.kind === 'file') return !!file && await A.file(el);
    if (it.kind === 'location') return await A.location(el, it.value);
    if (it.kind === 'select' || it.kind === 'multiselect' || it.kind === 'boolean') return !!(await A.choice(it));
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
    el.focus();
    setValue(el, it.value);
    leave(el);
    return el.value === it.value || (el.type === 'number' && el.value !== '');
  };

  var run = async function () {
    await until(function () { return A.ready() || A.confirmed(); }, 45000);
    if (A.confirmed()) return; // landed on the thank-you page: nothing to fill
    if (!A.ready()) return post({ type: 'error', message: 'The application form did not load.' });
    await sleep(500);
    var filled = [], missed = [];
    // The resume first (Lever fills fields from it; ours then win), then everything else in page order.
    var todo = items.filter(function (it) { return it.value != null || it.kind === 'file'; });
    todo.sort(function (a, b) { return (b.role === 'resume') - (a.role === 'resume'); });
    for (var i = 0; i < todo.length; i++) {
      var it = todo[i];
      if (it.kind === 'file' && it.role !== 'resume') continue; // only the resume is ours to attach
      var ok = false;
      try { ok = await fill(it); } catch (e) { ok = false; }
      (ok ? filled : missed).push(it.name);
      await sleep(60);
    }
    // Lever's resume reader may land after we typed: put back anything it changed.
    await sleep(600);
    for (var j = 0; j < todo.length; j++) {
      var t = todo[j];
      if ((t.kind !== 'text' && t.kind !== 'textarea') || filled.indexOf(t.name) < 0) continue;
      var te = A.find(t);
      if (te && te.value !== t.value && (te.tagName === 'INPUT' || te.tagName === 'TEXTAREA')) { setValue(te, t.value); leave(te); }
    }
    var first = missed[0] && todo.find(function (x) { return x.name === missed[0]; });
    var focusEl = (first && A.find(first)) || A.find({ name: ats === 'lever' ? 'name' : '_systemfield_name' });
    if (focusEl && focusEl.scrollIntoView) focusEl.scrollIntoView({ block: 'center' });
    post({ type: 'filled', filled: filled, missed: missed });
  };

  var seen = false;
  setInterval(function () {
    if (seen) return;
    if (A.confirmed()) { seen = true; post({ type: 'submitted' }); }
  }, 800);

  run().catch(function (e) { post({ type: 'error', message: String(e && e.message || e) }); });
})`;

/** The script to inject into this ATS's form: its page driver called with the plan and the resume file. */
export function buildFormFillScript(ats: Ats, items: FillItem[], file: FillFile | null): string {
  if (ats === 'greenhouse') return buildGreenhouseFillScript(items, file);
  const slim = items.map((i) => ({ name: i.name, kind: i.kind, role: i.role ?? null, value: i.value }));
  return `${PAGE_SCRIPT}(${JSON.stringify(ats)}, ${JSON.stringify(slim)}, ${JSON.stringify(file)});\ntrue;`;
}
