/* Screwball Scramble controller — UI. State lives on the server; every change is PUT back and fanned out over SSE. */
(() => {
  'use strict';
  const S = window.Scramble;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  let state = S.defaultState();
  let offset = 0;            // server clock − local clock
  let connected = false;
  let tableDirty = false;    // a remote update arrived while the operator was typing in the table
  const now = () => Date.now() + offset;

  // ---------------------------------------------------------------- sync backends
  // Hosted (scramble.thetex.uk): Firebase Realtime Database over its REST API — vMix reads
  //   <databaseURL>/scramble/output.json. Local (node server.js): the bundled server's API.
  const CFG = window.SCRAMBLE_CONFIG || {};
  const DB = (CFG.databaseURL || '').replace(/\/+$/, '');
  const PATHKEY = (CFG.path || 'scramble').replace(/[^a-zA-Z0-9_-]/g, '');
  const HOSTED = !!DB;
  const FEED = (CFG.feedURL || '').replace(/\/+$/, '');
  const feedUrl = (name) => !HOSTED ? new URL(name + '.json', location.href).href
    : FEED ? `${FEED}/${name}.json`            // Cloudflare Worker: exact column names, in order
    : `${DB}/${PATHKEY}/${name}.json`;         // straight from Firebase (columns alphabetical)

  let pushTimer = null;
  function commit(immediate) {
    renderAll(true);
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, immediate ? 0 : 250);
  }
  // Writes go out one at a time, in order, so a late clock tick can never overwrite a newer save.
  let chain = Promise.resolve();
  const enqueue = (fn) => (chain = chain.then(fn, fn));
  function push() { pushTimer = null; return enqueue(pushNow); }
  async function pushNow() {
    try {
      if (HOSTED) {
        state.rev = (state.rev || 0) + 1;
        const t = Date.now();
        const r = await fetch(`${DB}/${PATHKEY}.json`, { method: 'PUT', body: JSON.stringify({ state, output: S.buildOutput(state, t), table: S.buildTable(S.buildOutput(state, t)), data: S.buildFull(state, t) }) });
        if (!r.ok) throw new Error(r.status);
      } else {
        const r = await fetch('api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state }) });
        const j = await r.json();
        if (j.ok) state.rev = j.rev;
      }
    } catch { toast('Could not save — check the connection'); }
  }
  // While the stopwatch runs, keep the clock fields in the hosted feed ticking (state itself is untouched).
  function pushClock() { if (HOSTED && state.timer.running && !pushTimer) enqueue(pushClockNow); }
  async function pushClockNow() {
    if (!state.timer.running || pushTimer) return;
    const t = Date.now();
    try { await fetch(`${DB}/${PATHKEY}.json`, { method: 'PATCH', body: JSON.stringify({ output: S.buildOutput(state, t), table: S.buildTable(S.buildOutput(state, t)), data: S.buildFull(state, t) }) }); } catch { /* next tick */ }
  }
  let refreshedFeed = false;
  async function refreshFeed() {
    const t = Date.now();
    try { await fetch(`${DB}/${PATHKEY}.json`, { method: 'PATCH', body: JSON.stringify({ state, output: S.buildOutput(state, t), table: S.buildTable(S.buildOutput(state, t)), data: S.buildFull(state, t) }) }); } catch { /* next save will do it */ }
  }
  function applyRemote(remote) {
    if (!remote) return;
    if (pushTimer && (remote.rev || 0) <= state.rev) return; // our own pending edit is newer
    state = S.sanitizeState(remote);
    renderAll(false);
  }
  function connect() {
    if (HOSTED) {
      const es = new EventSource(`${DB}/${PATHKEY}/state.json`);
      es.onopen = () => { connected = true; renderStatus(); };
      es.onerror = () => { connected = false; renderStatus(); };
      es.addEventListener('put', (ev) => {
        const { path, data } = JSON.parse(ev.data);
        if (path === '/') {
          if (data) applyRemote(data);
          // first load: rewrite the feed (or seed an empty database) so vMix always gets this version's format
          if (!refreshedFeed) { refreshedFeed = true; enqueue(refreshFeed); }
        }
      });
      es.addEventListener('patch', () => { es.close(); setTimeout(connect, 100); });
      es.addEventListener('cancel', () => { connected = false; renderStatus(); toast('Database refused access — check the rules'); });
      return;
    }
    const es = new EventSource('api/events');
    es.onopen = () => { connected = true; renderStatus(); };
    es.onerror = () => { connected = false; renderStatus(); };
    es.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      offset = msg.serverNow - Date.now();
      applyRemote(msg.state);
    };
  }

  // ---------------------------------------------------------------- helpers
  const cur = () => S.currentPlayer(state);
  // Attempts are unlimited: each stop / DNF adds a new one until the player is marked Done (or Next player).
  function addAttempt(p, v) { p.times.push(v); return p.times.length; }
  function blockedIfDone(p) {
    if (p && p.done) { toast(`${p.name} is marked done — press Undo done to add more attempts`); return true; }
    return false;
  }
  function setTime(p, i, v) { while (p.times.length <= i) p.times.push(null); p.times[i] = v; }

  function startStop() {
    const t = state.timer;
    if (t.running) {
      t.elapsed += now() - t.startedAt; t.running = false;
      const p = cur();
      if (p) {
        const v = Math.floor(t.elapsed / 10) / 100;
        const n = addAttempt(p, v);
        toast(`${p.name}: attempt ${n} = ${S.formatTime(v, state.settings)}`);
      }
    } else {
      if (!cur()) return toast('Pick a current player first');
      if (blockedIfDone(cur())) return;
      if (t.elapsed > 0) t.elapsed = 0; // each run starts from zero
      t.startedAt = now(); t.running = true;
    }
    commit(true);
  }
  function resetClock() { state.timer = { running: false, startedAt: 0, elapsed: 0 }; commit(true); }
  function dnf() {
    const p = cur(); if (!p) return toast('Pick a current player first');
    if (blockedIfDone(p)) return;
    state.timer = { running: false, startedAt: 0, elapsed: 0 };
    const n = addAttempt(p, S.DNF); toast(`${p.name}: attempt ${n} = DNF`); commit(true);
  }
  function markDone() { const p = cur(); if (!p) return; p.done = !p.done; commit(true); }
  function nextUp() {
    const n = S.nextPlayer(state);
    const p = cur(); if (p && !state.timer.running && p.times.some((t) => t != null)) p.done = true;
    if (!n) return toast('Everyone is done');
    state.currentId = n.id; state.timer = { running: false, startedAt: 0, elapsed: 0 }; commit(true);
  }

  // ---------------------------------------------------------------- render
  function renderAll(local) {
    renderHeader(); renderCurrent(); renderLeaderboard(); renderSettings();
    const ae = document.activeElement;
    if (ae && ae.closest && ae.closest('#players-body')) { if (!local) tableDirty = true; refreshTableDecor(); }
    else renderTable();
  }
  function renderStatus() {
    const el = $('#st-server');
    const what = HOSTED ? 'Database' : 'Server';
    el.textContent = `${what}: ${connected ? 'live' : 'offline'}`;
    el.className = 'pill ' + (connected ? 'ok' : 'bad');
  }
  function renderHeader() { $('#hdr-title').textContent = state.settings.title || 'Screwball Scramble'; document.title = `${state.settings.title} — AB LIVE`; }

  function renderCurrent() {
    const p = cur(), st = state.settings;
    const nm = $('#cur-name'); nm.textContent = p ? p.name || '(no name)' : 'No player selected'; nm.classList.toggle('empty', !p);
    const n = S.nextPlayer(state); $('#next-name').textContent = n ? n.name : '—';
    const rank = S.ranking(state).find((r) => p && r.p.id === p.id);
    const pos = $('#cur-pos');
    if (rank && rank.rank) { pos.textContent = `${S.ordinal(rank.rank)} place`; pos.className = 'chip ok'; }
    else if (rank && rank.best === S.DNF) { pos.textContent = 'DNF'; pos.className = 'chip warn'; }
    else { pos.textContent = 'No result'; pos.className = 'chip off'; }

    const top = p ? S.topAttempts(p, st.attempts) : [];
    const total = p ? S.attemptCount(p) : 0;
    $('#cur-attempts').innerHTML = Array.from({ length: st.attempts }, (_, i) => {
      const a = top[i];
      const cls = ['attempt', a && i === 0 && typeof a.t === 'number' ? 'best' : '', a && a.t === S.DNF ? 'dnf' : '', !a && i === top.length ? 'next' : ''].join(' ');
      return `<div class="${cls}"><div class="lbl"><span>${a ? `#${i + 1} · Attempt ${a.i + 1}` : `#${i + 1}`}</span></div><div class="val">${a ? esc(S.formatTime(a.t, st)) : '<span class="dim">—</span>'}</div></div>`;
    }).join('');
    $('#cur-count').textContent = p ? `${total} attempt${total === 1 ? '' : 's'}${total > st.attempts ? ` · showing best ${st.attempts}` : ''}${p.done ? ' · done' : ''}` : '';

    const running = state.timer.running;
    const b = $('#btn-start'); b.innerHTML = running ? 'Stop <kbd>Space</kbd>' : 'Start <kbd>Space</kbd>';
    b.classList.toggle('stop', running); b.classList.toggle('primary', !running);
    $('#btn-done').textContent = p && p.done ? 'Undo done' : 'Done ✓';
    ['#btn-start', '#btn-dnf', '#btn-done'].forEach((s) => ($(s).disabled = !p));
    renderClock();
  }
  function renderClock() {
    const running = state.timer.running;
    $('#clock').textContent = S.formatTime(S.clockMs(state, now()) / 1000, { ...state.settings, format: 'mss' });
    $('#clock').classList.toggle('running', running);
    const tl = $('#clock-tally'); tl.textContent = running ? 'Running' : 'Stopped'; tl.classList.toggle('on', running);
  }

  function renderTable() {
    tableDirty = false;
    const st = state.settings;
    $('#players-head').innerHTML = `<th>On</th><th>#</th><th>Name</th>${Array.from({ length: st.attempts }, (_, i) => `<th>Best ${i + 1}</th>`).join('')}<th>Add time</th><th class="num">Tries</th><th style="text-align:right">Best</th><th>Done</th><th></th>`;
    $('#players-body').innerHTML = state.players.map((p) => `
      <tr data-id="${p.id}">
        <td class="c"><input type="radio" name="cur" data-k="cur" ${p.id === state.currentId ? 'checked' : ''} title="Make current player"></td>
        <td class="rank"></td>
        <td><input type="text" data-k="name" value="${esc(p.name)}" placeholder="Name"></td>
        ${(() => { const top = S.topAttempts(p, st.attempts); return Array.from({ length: st.attempts }, (_, i) => top[i]
          ? `<td class="t"><input type="text" data-k="t" data-i="${top[i].i}" value="${esc(S.formatTime(top[i].t, st))}" title="Attempt ${top[i].i + 1} — clear it to delete"></td>`
          : '<td class="t"><input type="text" disabled placeholder="—"></td>').join(''); })()}
        <td class="t add"><input type="text" data-k="add" placeholder="+ time"></td>
        <td class="tries"></td>
        <td class="best"></td>
        <td class="c"><input type="checkbox" data-k="done" ${p.done ? 'checked' : ''}></td>
        <td class="x"><button data-k="del" title="Remove player">✕</button></td>
      </tr>`).join('');
    refreshTableDecor();
  }
  function refreshTableDecor() {
    const rank = S.ranking(state);
    for (const tr of document.querySelectorAll('#players-body tr')) {
      const p = state.players.find((x) => x.id === tr.dataset.id); if (!p) continue;
      const r = rank.find((x) => x.p.id === p.id);
      tr.classList.toggle('on', p.id === state.currentId); tr.classList.toggle('done', p.done);
      tr.querySelector('.rank').textContent = r && r.rank ? S.ordinal(r.rank) : '';
      tr.querySelector('.best').textContent = S.formatTime(S.bestOf(p), state.settings);
      tr.querySelector('.tries').textContent = S.attemptCount(p) || '';
      const radio = tr.querySelector('[data-k=cur]'); if (radio) radio.checked = p.id === state.currentId;
    }
  }

  function renderLeaderboard() {
    const rows = S.ranking(state).slice(0, state.settings.lbRows);
    $('#lb-count').textContent = `${rows.length} shown`;
    $('#lb').innerHTML = rows.length ? rows.map((r) => `
      <div class="r ${r.p.id === state.currentId ? 'cur' : ''} ${r.best === S.DNF ? 'dnf' : ''}">
        <div class="p">${r.rank || '–'}</div><div class="n">${esc(r.p.name)}</div><div class="t">${esc(S.formatTime(r.best, state.settings)) || '—'}</div>
      </div>`).join('') : '<div class="empty">No times yet</div>';
  }

  function renderSettings() {
    const st = state.settings;
    for (const k of ['title', 'attempts', 'feedAttempts', 'lbRows', 'lbShow', 'format', 'decimals']) {
      const el = $('#set-' + k); if (el && document.activeElement !== el) el.value = st[k];
    }
  }

  async function renderUrls() {
    const rows = [[HOSTED ? 'vMix JSON' : 'vMix JSON (this PC)', feedUrl('output')], ['Nested JSON', feedUrl('data')]];
    if (!HOSTED) {
      try {
        const info = await (await fetch('api/info')).json();
        for (const ip of info.addresses) rows.push([`vMix JSON (LAN ${ip})`, `http://${ip}:${info.port}/output.json`]);
      } catch { /* offline */ }
    }
    $('#urls').innerHTML = rows.map(([k, u]) => `<div class="url"><span class="k">${esc(k)}</span><code>${esc(u)}</code><button class="small" data-copy="${esc(u)}">Copy</button></div>`).join('');
  }

  // ---------------------------------------------------------------- events
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.tab) {
      document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b === t));
      document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('on', s.id === 'tab-' + t.dataset.tab));
      if (t.dataset.tab === 'vmix') renderUrls();
    }
    if (t.dataset.copy) copyText(t.dataset.copy, t);
    if (t.dataset.k === 'del') {
      const id = t.closest('tr').dataset.id, p = state.players.find((x) => x.id === id);
      if (p && (p.times.every((x) => x == null) || confirmBox(`Remove ${p.name} and their times?`))) {
        state.players = state.players.filter((x) => x.id !== id);
        if (state.currentId === id) state.currentId = null;
        commit(true); renderTable();
      }
    }
  });
  $('#btn-start').onclick = startStop;
  $('#btn-reset').onclick = resetClock;
  $('#btn-dnf').onclick = dnf;
  $('#btn-done').onclick = markDone;
  $('#btn-next').onclick = nextUp;
  $('#btn-add').onclick = () => { state.players.push({ id: S.uid(), name: `Player ${state.players.length + 1}`, times: [], done: false }); commit(true); renderTable(); };
  $('#btn-clear-times').onclick = () => {
    if (!confirmBox('Clear every time and done flag? Names stay.')) return;
    state.players.forEach((p) => { p.times = []; p.done = false; }); state.timer = { running: false, startedAt: 0, elapsed: 0 };
    commit(true); renderTable();
  };
  $('#btn-reset-all').onclick = () => {
    if (!confirmBox('Reset everything? All names and times will be lost.')) return;
    const rev = state.rev; state = S.defaultState(); state.rev = rev; commit(true); renderTable();
  };
  $('#btn-export').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.download = `scramble-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`; a.click();
  };
  $('#file-import').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const rev = state.rev; state = S.sanitizeState(JSON.parse(await f.text())); state.rev = rev; commit(true); renderTable(); toast('Backup restored'); }
    catch { toast('That file is not a valid backup'); }
    e.target.value = '';
  };

  const body = $('#players-body');
  body.addEventListener('input', (e) => {
    const el = e.target, tr = el.closest('tr'); if (!tr) return;
    const p = state.players.find((x) => x.id === tr.dataset.id); if (!p) return;
    if (el.dataset.k === 'name') { p.name = el.value; commit(); }
    if (el.dataset.k === 't') {
      const v = S.parseTime(el.value);
      el.classList.toggle('bad', v === undefined);
      if (v !== undefined) { setTime(p, +el.dataset.i, v); commit(); }
    }
  });
  body.addEventListener('change', (e) => {
    const el = e.target, tr = el.closest('tr'); if (!tr) return;
    const p = state.players.find((x) => x.id === tr.dataset.id); if (!p) return;
    if (el.dataset.k === 'cur') { state.currentId = p.id; state.timer = { running: false, startedAt: 0, elapsed: 0 }; commit(true); }
    if (el.dataset.k === 'done') { p.done = el.checked; commit(true); }
    if (el.dataset.k === 'add' && el.value.trim()) { addFromCell(el); return; }
    if (el.dataset.k === 't' && !el.classList.contains('bad')) el.value = S.formatTime(p.times[+el.dataset.i] ?? null, state.settings);
  });
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.dataset.k === 'add') { addFromCell(e.target); return; }
    e.target.blur();
  });
  function addFromCell(el) {
    const tr = el.closest('tr'), p = state.players.find((x) => x.id === tr.dataset.id); if (!p) return;
    const v = S.parseTime(el.value);
    if (v === null) { el.classList.remove('bad'); return; }
    if (v === undefined) { el.classList.add('bad'); return toast('Use 12.34, 1:02.5 or DNF'); }
    el.classList.remove('bad'); el.value = '';
    const n = addAttempt(p, v); toast(`${p.name}: attempt ${n} = ${S.formatTime(v, state.settings)}`);
    commit(true); el.blur(); renderTable();
  }
  body.addEventListener('focusout', () => setTimeout(() => {
    if (tableDirty && !(document.activeElement && document.activeElement.closest('#players-body'))) renderTable();
  }, 0));

  for (const k of ['title', 'attempts', 'feedAttempts', 'lbRows', 'lbShow', 'format', 'decimals']) {
    $('#set-' + k).addEventListener('input', (e) => {
      const v = e.target.value;
      state.settings[k] = ['attempts', 'feedAttempts', 'lbRows', 'decimals'].includes(k) ? (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : state.settings[k]) : v;
      state = S.sanitizeState(state); commit(); renderTable();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'Space') { e.preventDefault(); startStop(); }
    else if (e.key === 'r' || e.key === 'R') resetClock();
    else if (e.key === 'd' || e.key === 'D') dnf();
    else if (e.key === 'n' || e.key === 'N') nextUp();
  });

  // The Clipboard API only exists on https (or localhost); fall back to a hidden textarea + execCommand elsewhere.
  async function copyText(text, btn) {
    let ok = false;
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); ok = true; } } catch { /* fall through */ }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    if (ok) {
      toast('Copied');
      if (btn) { const old = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(() => (btn.textContent = old), 1500); }
    } else {
      // last resort: select the URL so it can be copied by hand
      const code = btn && btn.parentElement.querySelector('code');
      if (code) { const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
      toast('Press Ctrl/Cmd+C to copy');
    }
  }

  function confirmBox(msg) { return window.confirm(msg); }
  let toastT; function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }

  // ---------------------------------------------------------------- go
  $('#open-json').href = feedUrl('output');
  document.querySelectorAll('.local-only').forEach((el) => (el.hidden = HOSTED));
  document.querySelectorAll('.hosted-only').forEach((el) => (el.hidden = !HOSTED));
  renderAll(false); renderStatus(); connect();
  setInterval(() => { if (state.timer.running) renderClock(); }, 33);
  setInterval(() => { if (state.timer.running) pushClock(); }, 500);
})();
