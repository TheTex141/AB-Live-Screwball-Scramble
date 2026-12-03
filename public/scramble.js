/*
 * Screwball Scramble — shared game logic (runs in Node and in the browser).
 * Replaces the spreadsheet's HELPER / SORT / FILTER formulas:
 *   best time per player → ranked leaderboard → flat rows for vMix.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Scramble = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DNF = 'DNF';
  const MAX_ATTEMPTS = 500;  // stored per player (effectively unlimited)
  const MAX_SHOWN = 5;       // best attempts shown on the page / in the feed

  function uid() { return Math.random().toString(36).slice(2, 10); }

  function defaultState() {
    const players = [];
    for (let i = 1; i <= 10; i++) players.push({ id: uid(), name: `Player ${i}`, times: [], done: false });
    return {
      rev: 0,
      settings: { v: 2, title: 'Screwball Scramble', attempts: 5, feedAttempts: 5, decimals: 2, format: 'mss', lbRows: 10, lbShow: 'results' },
      players,
      currentId: null,
      timer: { running: false, startedAt: 0, elapsed: 0 },
    };
  }

  const clampInt = (v, lo, hi, d) => { v = parseInt(v, 10); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

  function sanitizeTime(t) {
    if (t === DNF || t === 'dnf') return DNF;
    if (t === null || t === undefined || t === '' || t === 'N/A') return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : null;
  }

  function sanitizeState(s) {
    const d = defaultState();
    if (!s || typeof s !== 'object') return d;
    const st = s.settings || {};
    const settings = {
      v: 2,
      title: typeof st.title === 'string' ? st.title.slice(0, 80) : d.settings.title,
      // 'attempts' = how many of each player's best attempts are shown (older saves meant attempts per player → show 5)
      attempts: (st.v || 1) < 2 ? MAX_SHOWN : clampInt(st.attempts, 1, MAX_SHOWN, d.settings.attempts),
      // how many attempts go into the vMix feed (0 = all of them)
      feedAttempts: clampInt(st.feedAttempts, 0, MAX_ATTEMPTS, d.settings.feedAttempts),
      decimals: clampInt(st.decimals, 0, 3, d.settings.decimals),
      format: st.format === 'ss' ? 'ss' : 'mss',
      lbRows: clampInt(st.lbRows, 1, 50, d.settings.lbRows),
      lbShow: st.lbShow === 'all' ? 'all' : 'results',
    };
    const players = Array.isArray(s.players) ? s.players.slice(0, 100).map((p) => ({
      id: typeof p.id === 'string' && p.id ? p.id.slice(0, 20) : uid(),
      name: String(p.name ?? '').slice(0, 60),
      times: (Array.isArray(p.times) ? p.times : []).slice(0, MAX_ATTEMPTS).map(sanitizeTime),
      done: !!p.done,
    })) : d.players;
    const currentId = players.some((p) => p.id === s.currentId) ? s.currentId : null;
    const t = s.timer || {};
    const timer = { running: !!t.running, startedAt: Number(t.startedAt) || 0, elapsed: Math.max(0, Number(t.elapsed) || 0) };
    return { rev: Number(s.rev) || 0, settings, players, currentId, timer };
  }

  // ---------------------------------------------------------------- times
  /** "1:02.35", "62.35", "62", "1:02" → seconds; "dnf" → DNF; "" → null; bad → undefined */
  function parseTime(str) {
    str = String(str ?? '').trim();
    if (!str || /^n\/?a$/i.test(str)) return null;
    if (/^dnf$/i.test(str)) return DNF;
    const m = str.match(/^(?:(\d+):)?(\d+(?:[.,]\d+)?)$/);
    if (!m) return undefined;
    const sec = (m[1] ? parseInt(m[1], 10) * 60 : 0) + parseFloat(m[2].replace(',', '.'));
    return Math.round(sec * 1000) / 1000;
  }

  function formatTime(t, settings) {
    if (t === DNF) return DNF;
    if (t === null || t === undefined || !Number.isFinite(t)) return '';
    const dec = settings ? settings.decimals : 2;
    const f = Math.pow(10, dec);
    const total = Math.floor(t * f + 1e-6) / f; // truncate, like a stopwatch
    if (settings && settings.format === 'ss') return total.toFixed(dec);
    const m = Math.floor(total / 60);
    const s = total - m * 60;
    let ss = s.toFixed(dec);
    if (s < 10) ss = '0' + ss;
    return `${m}:${ss}`;
  }

  /** A player's recorded attempts, best first: valid times fastest → slowest, then DNFs (in order). */
  function topAttempts(p, n) {
    const list = [];
    p.times.forEach((t, i) => { if (t !== null && t !== undefined) list.push({ i, t }); });
    list.sort((a, b) => {
      const ka = typeof a.t === 'number' ? 0 : 1, kb = typeof b.t === 'number' ? 0 : 1;
      return ka - kb || (ka === 0 ? a.t - b.t : 0) || a.i - b.i;
    });
    return n ? list.slice(0, n) : list;
  }
  function attemptCount(p) { return p.times.filter((t) => t !== null && t !== undefined).length; }
  function lastAttempt(p) { for (let i = p.times.length - 1; i >= 0; i--) if (p.times[i] != null) return p.times[i]; return null; }

  function bestOf(p) {
    const times = p.times;
    const nums = times.filter((t) => typeof t === 'number');
    if (nums.length) return Math.min.apply(null, nums);
    if (times.includes(DNF)) return DNF;
    return null;
  }

  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  /** Ranked list: fastest valid time first, then DNF, then (optionally) no result. Ties share a position. */
  function ranking(state) {
    const { settings } = state;
    const rows = state.players
      .filter((p) => p.name.trim())
      .map((p, idx) => ({ p, idx, best: bestOf(p) }))
      .filter((r) => settings.lbShow === 'all' || r.best !== null);
    const key = (b) => (typeof b === 'number' ? [0, b] : b === DNF ? [1, 0] : [2, 0]);
    rows.sort((a, b) => { const ka = key(a.best), kb = key(b.best); return ka[0] - kb[0] || ka[1] - kb[1] || a.idx - b.idx; });
    let pos = 0;
    rows.forEach((r, i) => {
      const prev = rows[i - 1];
      const tie = prev && typeof r.best === 'number' && r.best === prev.best;
      if (!tie) pos = i + 1;
      r.rank = typeof r.best === 'number' ? pos : null;
    });
    return rows;
  }

  function clockMs(state, now) {
    const t = state.timer;
    return t.elapsed + (t.running ? Math.max(0, now - t.startedAt) : 0);
  }

  function currentPlayer(state) { return state.players.find((p) => p.id === state.currentId) || null; }

  function nextPlayer(state) {
    const list = state.players.filter((p) => p.name.trim());
    const i = list.findIndex((p) => p.id === state.currentId);
    for (let k = 1; k <= list.length; k++) {
      const p = list[(Math.max(i, -1) + k) % list.length];
      if (p && !p.done && p.id !== state.currentId) return p;
    }
    return null;
  }

  // ---------------------------------------------------------------- outputs
  /**
   * Flat rows for vMix — same columns as the spreadsheet's OUTPUT sheet
   * (LB_Position, LB_BestTime, LB_Name first, then C_NAME, C_TIME and extras).
   * Firebase sorts object keys alphabetically, so the hosted version also stores buildTable()'s
   * column-ordered form, which the Cloudflare Worker (worker/feed-worker.js) turns back into rows.
   * Row count is fixed (Leaderboard rows setting) so empty slots clear in vMix.
   */
  function buildOutput(state, now) {
    const { settings } = state;
    const rank = ranking(state);
    const cur = currentPlayer(state);
    const nxt = nextPlayer(state);
    const curRank = cur ? rank.find((r) => r.p.id === cur.id) : null;
    const clock = formatTime(clockMs(state, now) / 1000, settings);
    const top = cur ? topAttempts(cur, settings.feedAttempts || 0) : [];
    // fixed row count so empty slots clear in vMix; with "all" it grows to fit the current player's attempts
    const n = Math.max(settings.lbRows, settings.feedAttempts || top.length);
    const rows = [];
    for (let i = 0; i < n; i++) {
      const r = i < settings.lbRows ? rank[i] : null;
      const row = {
        // leaderboard columns first, in this order: position, time, name
        LB_Position: r && r.rank ? ordinal(r.rank) : r ? '-' : '',
        LB_BestTime: r ? formatTime(r.best, settings) : '',
        LB_Name: r ? r.p.name : '',
        C_NAME: i === 0 && cur ? cur.name : '',
        C_TIME: top[i] ? formatTime(top[i].t, settings) : '',
        C_ATTEMPT: top[i] ? String(top[i].i + 1) : '',
      };
      if (i === 0) {
        Object.assign(row, {
          C_BEST: cur ? formatTime(bestOf(cur), settings) : '',
          C_POS: curRank && curRank.rank ? ordinal(curRank.rank) : '',
          C_ATTEMPTS: cur ? String(attemptCount(cur)) : '',
          C_LAST: cur ? formatTime(lastAttempt(cur), settings) : '',
          C_CLOCK: clock,
          C_RUNNING: state.timer.running ? 'TRUE' : 'FALSE',
          NEXT_NAME: nxt ? nxt.name : '',
          TITLE: settings.title,
        });
      } else {
        Object.assign(row, { C_BEST: '', C_POS: '', C_ATTEMPTS: '', C_LAST: '', C_CLOCK: '', C_RUNNING: '', NEXT_NAME: '', TITLE: '' });
      }
      rows.push(row);
    }
    return rows;
  }

  /** Column-ordered form of buildOutput() — arrays keep their order in Firebase, objects don't. */
  function buildTable(rows) {
    const columns = rows.length ? Object.keys(rows[0]) : [];
    return { columns, rows: rows.map((r) => columns.map((c) => r[c] ?? '')) };
  }

  /** Structured feed for anything that prefers nested JSON (HTML overlays, Companion, etc.). */
  function buildFull(state, now) {
    const { settings } = state;
    const rank = ranking(state);
    const cur = currentPlayer(state);
    const nxt = nextPlayer(state);
    const curRank = cur ? rank.find((r) => r.p.id === cur.id) : null;
    return {
      title: settings.title,
      updated: new Date(now).toISOString(),
      clock: { running: state.timer.running, ms: clockMs(state, now), text: formatTime(clockMs(state, now) / 1000, settings) },
      current: cur ? {
        name: cur.name,
        top: topAttempts(cur, settings.feedAttempts || 0).map((a) => ({ attempt: a.i + 1, time: formatTime(a.t, settings) })),
        attempts: attemptCount(cur),
        last: formatTime(lastAttempt(cur), settings),
        best: formatTime(bestOf(cur), settings),
        position: curRank && curRank.rank ? ordinal(curRank.rank) : '',
      } : null,
      next: nxt ? { name: nxt.name } : null,
      leaderboard: rank.slice(0, settings.lbRows).map((r) => ({
        position: r.rank ? ordinal(r.rank) : '-', time: formatTime(r.best, settings), name: r.p.name, rank: r.rank, seconds: typeof r.best === 'number' ? r.best : null,
      })),
    };
  }

  return { DNF, MAX_ATTEMPTS, MAX_SHOWN, topAttempts, attemptCount, lastAttempt, uid, defaultState, sanitizeState, parseTime, formatTime, bestOf, ranking, ordinal, clockMs, currentPlayer, nextPlayer, buildOutput, buildTable, buildFull };
});
