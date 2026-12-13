// Greenhouse autofill, part 2: the script the app injects into the real job-boards.greenhouse.io form
// (inside the in-app browser). It types the planned answers the way a person would, attaches the tailored
// resume, reports what it filled, and notices the confirmation page. It never clicks Submit.
//
// Kept as plain ES2017 source in a string: it runs in the web page, not in the app's bundle, so it must not
// depend on any bundler helper.

import type { FillItem } from './greenhouse.ts';

export interface FillFile {
  base64: string;
  name: string;
  type: string;
}

/** Messages the page posts back to the app. */
export type FillMessage =
  | { type: 'filled'; filled: string[]; missed: string[] }
  | { type: 'submitted' }
  | { type: 'error'; message: string };

const PAGE_SCRIPT = String.raw`
(function (items, file) {
  if (window.__swipeApplyFill) return; // once per page
  window.__swipeApplyFill = true;
  var post = function (m) {
    var s = JSON.stringify(m);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
    else if (window.parent !== window) window.parent.postMessage(s, '*');
    window.__swipeApplyLast = m;
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var byId = function (id) { return document.getElementById(id); };
  var setValue = function (el, v) {
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  var key = function (el, k) {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true }));
  };
  // Greenhouse selects are react-select comboboxes. Their menus only open on real focus, which an embedded
  // browser doesn't always have, so pick through the component itself: the same selectOption call a tap on
  // an option makes. Falls back to opening the menu and tapping the option.
  var hydrated = function (el) {
    return Object.keys(el).some(function (k) { return k.indexOf('__reactProps') === 0 || k.indexOf('__reactFiber') === 0; });
  };
  var norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); };
  var selectOf = function (el) {
    var fk = Object.keys(el).find(function (k) { return k.indexOf('__reactFiber') === 0; });
    for (var f = fk && el[fk]; f; f = f.return) {
      if (f.stateNode && typeof f.stateNode.selectOption === 'function') return f.stateNode;
    }
    return null;
  };
  var best = function (opts, text, label) {
    var want = norm(text);
    var lab = function (o) { return norm(label(o)); };
    return opts.find(function (o) { return lab(o) === want; })
      || opts.find(function (o) { return lab(o).indexOf(want) === 0; })
      || opts.find(function (o) { return lab(o).indexOf(want) >= 0; })
      || null;
  };
  var pick = async function (el, text, search, waitMs) {
    var sel = selectOf(el);
    if (sel) {
      var label = function (o) { return sel.props.getOptionLabel ? sel.props.getOptionLabel(o) : o.label; };
      if (search && sel.props.onInputChange) sel.props.onInputChange(search, { action: 'input-change', prevInputValue: '' });
      var deadline = Date.now() + (waitMs || 1500), hit = null;
      do {
        sel = selectOf(el) || sel;
        hit = best(sel.props.options || [], text, label);
        if (hit) break;
        await sleep(150);
      } while (Date.now() < deadline);
      if (hit) { sel.selectOption(hit); await sleep(80); return true; }
      if (search && sel.props.onInputChange) sel.props.onInputChange('', { action: 'input-change', prevInputValue: search });
      return false;
    }
    el.focus();
    key(el, 'ArrowDown');
    var end = Date.now() + (waitMs || 1500), opts = [];
    while (Date.now() < end) {
      opts = Array.prototype.slice.call(document.querySelectorAll('[id^="react-select-' + el.id + '-option-"]'));
      if (opts.length) break;
      await sleep(100);
    }
    var o = best(opts, text, function (x) { return x.textContent; });
    if (!o) { el.blur(); return false; }
    o.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    o.click();
    await sleep(120);
    el.blur();
    return true;
  };
  // Some multi-selects are a fieldset of checkboxes: tick the one whose label matches.
  var tick = function (el, text) {
    var boxes = Array.prototype.slice.call(el.querySelectorAll('input[type="checkbox"]'));
    var lab = function (b) { var l = document.querySelector('label[for="' + CSS.escape(b.id) + '"]'); return l ? l.textContent : ''; };
    var b = best(boxes, text, lab);
    if (!b) return false;
    if (!b.checked) b.click();
    return b.checked;
  };
  var attach = function (el) {
    var bin = atob(file.base64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var dt = new DataTransfer();
    dt.items.add(new File([bytes], file.name, { type: file.type }));
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };

  // Greenhouse uploads a file the moment it is picked, through upload fields it fetches after the page loads;
  // a file picked before then fails. So wait for that request, attach, and check the upload took: the file's
  // name shown with no error. On an error, remove the file and pick it once more.
  var fieldsReady = async function () {
    for (var w = 0; w < 60; w++) {
      var done = performance.getEntriesByType('resource').some(function (e) { return e.name.indexOf('presigned_fields') >= 0 && e.responseEnd > 0; });
      if (done) { await sleep(300); return; }
      await sleep(250);
    }
  };
  var uploadBox = function (name) { return document.querySelector('[aria-labelledby="upload-label-' + name + '"]'); };
  var uploaded = function (name) {
    var g = uploadBox(name);
    return !!g && !!g.querySelector('.file-upload__filename') && !g.querySelector('.upload-label--error, [role="progressbar"]');
  };
  var upload = async function (name) {
    await fieldsReady();
    for (var tries = 0; tries < 2; tries++) {
      var g = uploadBox(name), rm = g && g.querySelector('button[aria-label="Remove file"]');
      if (!byId(name) && rm) { rm.click(); for (var r = 0; r < 20 && !byId(name); r++) await sleep(100); }
      if (!byId(name)) return false;
      attach(byId(name));
      for (var w = 0; w < 60; w++) {
        await sleep(250);
        if (uploaded(name)) { await sleep(400); if (uploaded(name)) return true; }
        g = uploadBox(name);
        if (g && g.querySelector('.upload-label--error')) break;
      }
    }
    return false;
  };

  var run = async function () {
    // Wait for the form to render AND hydrate. The page is server-rendered, so the fields exist before React
    // takes them over; anything typed before then is wiped, and uploads and selects have no listeners yet.
    var ready = function () { var f = byId('first_name'); return !!f && hydrated(f) && (!byId('resume') || hydrated(byId('resume'))); };
    for (var t = 0; t < 300 && !ready() && !confirmed(); t++) await sleep(150); // up to 45 s on a slow phone
    if (confirmed()) return; // landed on the thank-you page: nothing to fill
    if (!byId('first_name')) return post({ type: 'error', message: 'The application form did not load.' });
    if (!ready()) return post({ type: 'error', message: 'The application form did not finish loading.' });
    await sleep(500);
    var filled = [], missed = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.value == null && it.kind !== 'file') continue;
      var el = byId(it.kind === 'location' ? 'candidate-location' : it.name);
      if (!el) { missed.push(it.name); continue; }
      var ok = false;
      try {
        if (it.kind === 'file') ok = !!file && await upload(it.name);
        else if (el.querySelector && el.querySelector('input[type="checkbox"]')) ok = tick(el, it.value);
        else if (it.kind === 'select' || it.kind === 'multiselect') ok = await pick(el, it.value);
        else if (it.kind === 'location') {
          var city = it.value.split(',')[0].trim();
          ok = await pick(el, city, city, 5000);
        } else if (it.name === 'phone' && /^\+91[\s-]?/.test(it.value) && byId('country')) {
          await pick(byId('country'), 'India +91');
          setValue(el, it.value.replace(/^\+91[\s-]?/, '').replace(/[\s-]/g, ''));
          ok = true;
        } else { setValue(el, it.value); el.blur(); ok = true; }
      } catch (e) { ok = false; }
      (ok ? filled : missed).push(it.name);
      await sleep(60);
    }
    // A late re-render can still reset typed values: check them once and type again where they were lost.
    await sleep(700);
    for (var j = 0; j < items.length; j++) {
      var tx = items[j];
      if (tx.kind !== 'text' && tx.kind !== 'textarea') continue;
      if (filled.indexOf(tx.name) < 0 || tx.value == null) continue;
      var te = byId(tx.name);
      if (!te) continue;
      var want = tx.name === 'phone' && byId('country') ? tx.value.replace(/^\+91[\s-]?/, '').replace(/[\s-]/g, '') : tx.value;
      if (te.value !== want) { setValue(te, want); te.blur(); }
    }
    // Bring the student to the form: the first field left for them, else the top of the form.
    var focusEl = (missed[0] && byId(missed[0] === 'location' ? 'candidate-location' : missed[0])) || byId('first_name');
    if (focusEl && focusEl.scrollIntoView) focusEl.scrollIntoView({ block: 'center' });
    post({ type: 'filled', filled: filled, missed: missed });
  };

  // Greenhouse shows a confirmation page (or message) after a successful submit.
  var confirmed = function () {
    return /\/confirmation\b/.test(location.pathname)
      || /thank you for applying|application (has been )?(submitted|received)/i.test(document.body ? document.body.innerText.slice(0, 4000) : '');
  };
  var seen = false;
  setInterval(function () {
    if (seen) return;
    if (confirmed()) {
      seen = true;
      post({ type: 'submitted' });
    }
  }, 800);

  run().catch(function (e) { post({ type: 'error', message: String(e && e.message || e) }); });
})`;

/** The script to inject: the page function called with this application's plan and resume file. */
export function buildFillScript(items: FillItem[], file: FillFile | null): string {
  const slim = items.map((i) => ({ name: i.name, kind: i.kind, value: i.value }));
  return `${PAGE_SCRIPT}(${JSON.stringify(slim)}, ${JSON.stringify(file)});\ntrue;`;
}
