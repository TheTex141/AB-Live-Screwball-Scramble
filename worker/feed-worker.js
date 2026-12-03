/*
 * AB LIVE Screwball Scramble — vMix feed (Cloudflare Worker)
 *
 * Firebase returns object keys in alphabetical order, so the controller also stores the feed as
 * { columns: [...], rows: [[...]] }. This Worker turns that back into plain rows with the
 * columns in the controller's order (LB_Position, LB_BestTime, LB_Name first).
 *
 *   /output.json  → flat rows for vMix (exact column names, in order)
 *   /data.json    → nested JSON (passed straight through)
 */
const DB = 'https://ab-live-timesheets-default-rtdb.europe-west1.firebasedatabase.app/scramble';

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
};

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === '/data.json') {
        const r = await fetch(`${DB}/data.json`, { cf: { cacheTtl: 0 } });
        return new Response(await r.text(), { status: r.status, headers: HEADERS });
      }
      if (pathname === '/' || pathname === '/output.json') {
        const r = await fetch(`${DB}/table.json`, { cf: { cacheTtl: 0 } });
        const table = (await r.json()) || { columns: [], rows: [] };
        const columns = table.columns || [];
        const rows = (table.rows || []).map((row) => {
          const o = {};
          columns.forEach((c, i) => { o[c] = row && row[i] != null ? row[i] : ''; });
          return o;
        });
        return new Response(JSON.stringify(rows, null, 2), { headers: HEADERS });
      }
      return new Response('Not found', { status: 404, headers: HEADERS });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: HEADERS });
    }
  },
};
