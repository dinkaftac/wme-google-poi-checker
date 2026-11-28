// ==UserScript==
// @name         WME Google POI Checker
// @namespace    local.wme.google.poi.checker
// @author       dinkaftac
// @version      0.1.3
// @description  Lists Waze places whose linked Google place is permanently closed, temporarily closed or gone (broken link). Host script for the "WME Utils - SDK Google Link Enhancer" library.
// @match        https://www.waze.com/editor*
// @match        https://www.waze.com/*/editor*
// @match        https://beta.waze.com/editor*
// @match        https://beta.waze.com/*/editor*
// @exclude      https://www.waze.com/user/editor*
// @exclude      https://www.waze.com/editor/sdk/*
// @exclude      https://www.waze.com/*/editor/sdk/*
// @require      https://unpkg.com/@turf/turf@7/turf.min.js
// @require      https://update.greasyfork.org/scripts/569692/1955890/WME%20Utils%20-%20SDK%20Google%20Link%20Enhancer.js
// @run-at       document-end
// @grant        none
// @homepageURL  https://github.com/dinkaftac/wme-google-poi-checker
// @supportURL   https://github.com/dinkaftac/wme-google-poi-checker/issues
// @updateURL    https://raw.githubusercontent.com/dinkaftac/wme-google-poi-checker/main/wme-google-poi-checker.user.js
// @downloadURL  https://raw.githubusercontent.com/dinkaftac/wme-google-poi-checker/main/wme-google-poi-checker.user.js
// ==/UserScript==

/* global getWmeSdk, SDKGoogleLinkEnhancer, turf */
(() => {
  'use strict';

  const ID = 'wme-google-poi-checker';
  const NAME = 'Google POI Checker';
  const TAG = `[${NAME}]`;
  const warn = (...a) => console.warn(TAG, ...a);
  const info = (...a) => console.info(TAG, ...a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  let sdk, GLE;
  const ui = {};
  const PREF = 'wme-google-poi-checker:on';
  const readOn = () => { try { return localStorage.getItem(PREF) === '1'; } catch (e) { return false; } };
  const saveOn = v => { try { localStorage.setItem(PREF, v ? '1' : '0'); } catch (e) { /* ignore */ } };
  const state = { auto: false, scanning: false, lists: { red: [], yellow: [], purple: [] }, venues: 0, linked: 0, unknown: 0 };

  // The library keeps one flag per Google place: permclosed / tempclosed / notFound (an open place has no flag).
  const GROUPS = [
    { key: 'red', title: 'Red (Closed)', status: 'CLOSED_PERMANENTLY', color: '#e53935' },
    { key: 'yellow', title: 'Yellow (Temp Closed)', status: 'CLOSED_TEMPORARILY', color: '#f5a300' },
    { key: 'purple', title: 'Purple (Broken Link)', status: 'NOT_FOUND', color: '#8e24aa' },
  ];
  const GOOGLE_ID = /ChIJ[\w-]{10,}/;

  // ------------------------------------------------------------ data
  function statusKey(entry) {
    if (!entry) return null;
    if (entry.permclosed) return 'red';
    if (entry.tempclosed) return 'yellow';
    if (entry.notFound || entry.invalid) return 'purple';
    return null;
  }
  function venueMid(v) {
    const g = v && v.geometry;
    if (!g) return null;
    if (g.type === 'Point') return g.coordinates;
    const ring = g.type === 'Polygon' ? g.coordinates[0] : null;
    if (!ring || !ring.length) return null;
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [x, y] of ring) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
    return [(a + c) / 2, (b + d) / 2];
  }
  function lookup(cache, rawId) {                    // WME may store the id as-is or inside a longer string
    if (cache.has(rawId)) return { id: rawId, entry: cache.get(rawId) };
    const m = String(rawId).match(GOOGLE_ID);
    if (m && cache.has(m[0])) return { id: m[0], entry: cache.get(m[0]) };
    return null;
  }
  let sampleLogged = false;
  async function collect() {                         // read the library's cache; nothing is fetched here
    const venues = await sdk.DataModel.Venues.getAll();
    const cache = GLE.linkCache.cache;
    const lists = { red: [], yellow: [], purple: [] };
    let linked = 0, unknown = 0;
    for (const v of venues) {
      for (const raw of v.externalProviderIds || []) {
        linked++;
        if (!sampleLogged) { sampleLogged = true; info(`sample externalProviderId: ${String(raw).slice(0, 80)}`); }
        const hit = lookup(cache, raw);
        if (!hit) { unknown++; continue; }
        const key = statusKey(hit.entry);
        if (!key) continue;
        const m = venueMid(v);
        lists[key].push({ wazeId: v.id, name: (v.name || '').trim(), googleId: hit.id, status: GROUPS.find(g => g.key === key).status,
          lon: m ? m[0] : '', lat: m ? m[1] : '' });
      }
    }
    Object.assign(state, { lists, venues: venues.length, linked, unknown });
    render();
  }
  function csvText() {
    const esc = v => { const t = String(v ?? ''); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const cols = ['waze_id', 'waze_name', 'google_id', 'status', 'lon', 'lat'];
    const rows = [];
    for (const g of GROUPS) {
      if (g.key === 'yellow' && !GLE.showTempClosedPOIs) continue;
      for (const r of state.lists[g.key]) rows.push([r.wazeId, r.name, r.googleId, r.status, r.lon === '' ? '' : Number(r.lon).toFixed(6), r.lat === '' ? '' : Number(r.lat).toFixed(6)]);
    }
    return { rows: rows.length, text: '﻿' + [cols.join(','), ...rows.map(r => r.map(esc).join(','))].join('\r\n') };
  }

  // ------------------------------------------------------------ scan
  async function scan() {
    if (state.scanning) return;
    state.scanning = true;
    ui.scanBtn.disabled = true;
    try {
      if (!GLE) throw new Error('library not started');
      setStatus('Scanning: asking Google about the places on screen...');
      // The library has no public "scan" call. Setting showTempClosedPOIs makes it re-process every loaded venue,
      // and that step also requests any Google place it has not cached yet. Flip and restore inside its 150 ms debounce.
      const was = GLE.showTempClosedPOIs;
      GLE.showTempClosedPOIs = !was;
      GLE.showTempClosedPOIs = was;
      let last = -1, stable = 0;
      for (let t = 0; t < 40 && stable < 3; t++) {   // wait (up to ~20 s) until the cache stops growing
        await sleep(500);
        const n = GLE.linkCache.cache.size + (GLE.linkCache.pendingPromises ? GLE.linkCache.pendingPromises.size : 0);
        if (n === last) stable++; else { stable = 0; last = n; }
      }
      await collect();
      if (state.linked && state.unknown === state.linked) setStatus('No Google answers yet. Google Maps may still be loading: wait a few seconds and press Scan again.');
    } catch (e) {
      warn('scan failed', e);
      setStatus(`Scan failed: ${e.message || e}`);
    } finally {
      state.scanning = false;
      ui.scanBtn.disabled = false;
    }
  }

  // ------------------------------------------------------------ ui
  function h(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    Object.assign(e, props);
    e.append(...kids);
    return e;
  }
  const setStatus = t => { if (ui.status) ui.status.textContent = t; };
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall through */ }
    const ta = h('textarea', { value: text });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  function download(name, text) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function jumpTo(r) {
    try {
      if (r.lon !== '' && r.lat !== '') {
        const z = await sdk.Map.getZoomLevel();
        await sdk.Map.setMapCenter({ lonLat: { lon: Number(r.lon), lat: Number(r.lat) }, zoomLevel: Math.max(Number(z) || 0, 18) });
      }
      await sdk.Editing.setSelection({ selection: { ids: [String(r.wazeId)], objectType: 'venue' } });
    } catch (e) { warn('jump failed', e); }
  }
  function render() {
    if (!ui.groups) return;
    setStatus(`${state.venues} places loaded · ${state.linked} Google links · ${state.unknown} not checked yet`);
    for (const g of GROUPS) {
      const box = ui.groups[g.key];
      const hidden = g.key === 'yellow' && !GLE.showTempClosedPOIs;
      box.wrap.style.display = hidden ? 'none' : '';
      const rows = state.lists[g.key];
      box.count.textContent = String(rows.length);
      box.list.textContent = '';
      for (const r of rows.slice(0, 500)) {
        const row = h('div', { className: 'gpc-row', title: `${r.status}\nGoogle: ${r.googleId}\nClick to go to this place` },
          h('span', { textContent: r.name || '(no name)', className: 'gpc-name' }), h('span', { textContent: r.wazeId, className: 'gpc-id' }));
        row.onclick = () => jumpTo(r);
        box.list.append(row);
      }
      if (rows.length > 500) box.list.append(h('div', { textContent: `Showing 500 of ${rows.length}. Use CSV for all.`, className: 'gpc-more' }));
      if (!rows.length) box.list.append(h('div', { textContent: 'None found', className: 'gpc-more' }));
    }
  }
  function injectStyles() {
    if (document.getElementById('gpc-styles')) return;
    document.head.append(h('style', { id: 'gpc-styles', textContent: `
.gpc-panel { font-family: inherit; font-size: 12px; line-height: 1.4; color: var(--content_default); padding: 4px 12px 8px; box-sizing: border-box; }
.gpc-panel .gpc-header { background: linear-gradient(135deg, #0066cc, #0052a3); padding: 8px 10px; border-radius: 8px; margin-bottom: 8px; display: flex; justify-content: space-between; color: #fff; }
.gpc-panel .gpc-title { font-size: 13px; font-weight: 700; }
.gpc-panel .gpc-card { background: var(--background_default); border: 1px solid var(--hairline); border-radius: 8px; padding: 8px 10px; margin-bottom: 8px; }
.gpc-panel label { display: block; margin-bottom: 4px; cursor: pointer; }
.gpc-panel button { padding: 3px 10px; border: 1px solid var(--hairline); border-radius: 4px; background: var(--background_default); color: var(--content_p1); cursor: pointer; }
.gpc-panel button:hover:not(:disabled) { background: var(--primary, #4a90e2); color: #fff; border-color: var(--primary, #4a90e2); }
.gpc-panel button:disabled { opacity: .5; cursor: default; }
.gpc-panel summary { cursor: pointer; font-weight: 700; }
.gpc-panel .gpc-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; }
.gpc-panel .gpc-list { max-height: 170px; overflow: auto; border: 1px solid var(--hairline); border-radius: 4px; margin-top: 4px; }
.gpc-panel .gpc-row { display: flex; justify-content: space-between; gap: 6px; padding: 3px 6px; border-bottom: 1px solid var(--hairline); cursor: pointer; }
.gpc-panel .gpc-row:hover { background: rgba(74,144,226,.12); }
.gpc-panel .gpc-name { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gpc-panel .gpc-id { color: var(--content_p2); font-size: 10px; }
.gpc-panel .gpc-more { padding: 4px 6px; color: var(--content_p2); }
.gpc-panel .gpc-status { margin: 6px 0; color: var(--content_p2); min-height: 30px; }
` }));
  }
  function check(label, checked, onchange) {
    const cb = h('input', { type: 'checkbox', checked });
    cb.onchange = () => onchange(cb.checked);
    return h('label', {}, cb, ' ', label);
  }
  async function buildUi() {
    injectStyles();
    const tab = await Promise.resolve(sdk.Sidebar.registerScriptTab());
    tab.tabLabel.textContent = 'Google POI';
    tab.tabLabel.title = NAME;
    const root = tab.tabPane;
    root.classList.add('gpc-panel');

    ui.scanBtn = h('button', { textContent: 'Scan Venues', style: 'font-weight:700' });
    ui.scanBtn.onclick = () => scan();
    ui.status = h('div', { className: 'gpc-status', textContent: 'Press Scan Venues after the map has loaded.' });
    ui.groups = {};
    const groupEls = GROUPS.map(g => {
      const count = h('span', { textContent: '0' }), list = h('div', { className: 'gpc-list' });
      const wrap = h('details', { open: true, style: 'margin-top:6px' },
        h('summary', {}, h('span', { className: 'gpc-dot', style: `background:${g.color}` }), `${g.title} (`, count, ')'), list);
      ui.groups[g.key] = { wrap, count, list };
      return wrap;
    });
    const csvBtn = h('button', { textContent: 'Copy to CSV' });
    csvBtn.onclick = async () => {
      const { rows, text } = csvText();
      if (!rows) return setStatus('Nothing to copy yet. Press Scan Venues first.');
      const ok = await copyText(text);
      setStatus(ok ? `Copied ${rows} rows as CSV.` : 'Copy failed: use Download CSV.');
    };
    const dlBtn = h('button', { textContent: 'Download CSV' });
    dlBtn.onclick = () => {
      const { rows, text } = csvText();
      if (!rows) return setStatus('Nothing to download yet. Press Scan Venues first.');
      const d = new Date(), p2 = n => String(n).padStart(2, '0');
      download(`google-poi-checker-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.csv`, text);
      setStatus(`Downloaded ${rows} rows.`);
    };

    root.append(
      h('div', { className: 'gpc-header' }, h('span', { className: 'gpc-title', textContent: NAME }), h('span', { textContent: 'v0.1.3', style: 'font-size:10px;opacity:.8' })),
      h('div', { className: 'gpc-card' },
        check('Highlight closed / broken Google links on the map (asks Google about every place in view: slow, leave off when editing roads)', readOn(), v => { saveOn(v); try { if (v) GLE.enable(); else GLE.disable(); } catch (e) { warn('enable/disable failed', e); } }),
        check('Show temporarily closed places', GLE.showTempClosedPOIs, v => { try { GLE.showTempClosedPOIs = v; render(); } catch (e) { warn('toggle failed', e); } }),
        check('Update the lists when the map moves', state.auto, v => { state.auto = v; }),
        h('div', { style: 'margin-top:6px' }, ui.scanBtn)),
      ui.status,
      h('div', { className: 'gpc-card' }, ...groupEls,
        h('div', { style: 'margin-top:8px' }, csvBtn, ' ', dlBtn)),
    );

    let timer = 0;
    const later = () => { if (!state.auto || state.scanning) return; clearTimeout(timer); timer = setTimeout(() => collect().catch(e => warn('refresh failed', e)), 2000); };
    for (const eventName of ['wme-map-data-loaded', 'wme-map-move-end']) {
      try { sdk.Events.on({ eventName, eventHandler: later }); } catch (e) { warn(`could not listen to ${eventName}`, e); }
    }
    render();
  }

  // ------------------------------------------------------------ boot
  async function boot() {
    try {
      if (typeof SDKGoogleLinkEnhancer === 'undefined') return warn('The Google Link Enhancer library did not load (network blocked, or its @require address changed). This script is stopped; WME is not affected.');
      if (typeof turf === 'undefined') return warn('Turf.js did not load. This script is stopped; WME is not affected.');
      if (!window.SDK_INITIALIZED) return warn('SDK_INITIALIZED is missing: not running inside WME?');
      await window.SDK_INITIALIZED;
      sdk = getWmeSdk({ scriptId: ID, scriptName: NAME });
      if (!(await sdk.State.isReady())) await sdk.Events.once({ eventName: 'wme-ready' });
      GLE = new SDKGoogleLinkEnhancer(sdk, turf, { layerName: 'Google POI Checker' });
      if (readOn()) GLE.enable();
      info(`library ready (${readOn() ? 'on' : 'off until you tick the box'})`);
    } catch (e) { return warn('start-up failed', e); }
    try { await buildUi(); } catch (e) { warn('could not build the sidebar tab', e); }
  }
  boot();
})();
