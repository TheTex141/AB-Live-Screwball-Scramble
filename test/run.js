const assert = require('assert');
const S = require('../public/scramble.js');
const st = S.defaultState();
const [a, b, c, d] = st.players;
a.times = [12.5, S.DNF, 11.2]; b.times = [S.DNF]; c.times = [11.2]; d.times = [null, 65.432];
st.currentId = a.id;
assert.strictEqual(S.parseTime('1:02.35'), 62.35);
assert.strictEqual(S.parseTime('dnf'), S.DNF);
assert.strictEqual(S.parseTime(''), null);
assert.strictEqual(S.parseTime('abc'), undefined);
assert.strictEqual(S.formatTime(65.432, st.settings), '1:05.43');
assert.strictEqual(S.formatTime(9.5, st.settings), '0:09.50');
const out = S.buildOutput(st, Date.now());
assert.strictEqual(out.length, 10);
assert.deepStrictEqual(out.slice(0, 4).map((r) => [r.LB_Position, r.LB_Name, r.LB_BestTime]),
  [['1st', 'Player 1', '0:11.20'], ['1st', 'Player 3', '0:11.20'], ['3rd', 'Player 4', '1:05.43'], ['-', 'Player 2', 'DNF']]);
assert.strictEqual(out[4]['LB_Name'], '');
assert.strictEqual(out[0].C_NAME, 'Player 1');
assert.deepStrictEqual(out.slice(0, 3).map((r) => r.C_TIME), ['0:11.20', '0:12.50', 'DNF']);
assert.deepStrictEqual(out.slice(0, 3).map((r) => r.C_ATTEMPT), ['3', '1', '2']);
assert.strictEqual(out[0].C_ATTEMPTS, '3');
assert.strictEqual(out[0].C_LAST, '0:11.20');
assert.strictEqual(out[0].C_BEST, '0:11.20');
assert.strictEqual(out[0].C_POS, '1st');
assert.strictEqual(out[0].NEXT_NAME, 'Player 2');

// unlimited attempts, best 5 shown
const u = S.defaultState(); const q = u.players[0]; u.currentId = q.id;
q.times = [20, 15, S.DNF, 18, 30, 12, 25, 14, null, 40];
const uo = S.buildOutput(u, Date.now());
assert.deepStrictEqual(uo.slice(0, 6).map((r) => r.C_TIME), ['0:12.00', '0:14.00', '0:15.00', '0:18.00', '0:20.00', '']);
assert.deepStrictEqual(uo.slice(0, 5).map((r) => r.C_ATTEMPT), ['6', '8', '2', '4', '1']);
assert.strictEqual(uo[0].C_ATTEMPTS, '9');
assert.strictEqual(uo[0].C_LAST, '0:40.00');
assert.strictEqual(uo[0]['LB_BestTime'], '0:12.00');
// keeps more than 5 attempts through a save/load
assert.strictEqual(S.sanitizeState(JSON.parse(JSON.stringify(u))).players[0].times.length, 10);
// old saves (attempts per player = 3) switch to showing best 5
assert.strictEqual(S.sanitizeState({ settings: { attempts: 3 }, players: [] }).settings.attempts, 5);

// feed attempt count is separate from what the page shows
u.settings.feedAttempts = 7;
const f7 = S.buildOutput(u, Date.now());
assert.deepStrictEqual(f7.slice(0, 8).map((r) => r.C_TIME), ['0:12.00', '0:14.00', '0:15.00', '0:18.00', '0:20.00', '0:25.00', '0:30.00', '']);
u.settings.feedAttempts = 0; u.settings.lbRows = 3;
const fa = S.buildOutput(u, Date.now());
assert.strictEqual(fa.length, 9);
assert.strictEqual(fa[8].C_TIME, 'DNF');
u.settings.feedAttempts = 2;
assert.strictEqual(S.buildOutput(u, Date.now())[2].C_TIME, '');

// feed column order and the order-keeping table form
const cols = Object.keys(S.buildOutput(st, Date.now())[0]);
assert.deepStrictEqual(cols.slice(0, 3), ['LB_Position', 'LB_BestTime', 'LB_Name']);
const tb = S.buildTable(S.buildOutput(st, Date.now()));
assert.deepStrictEqual(tb.columns, cols);
assert.deepStrictEqual(tb.rows[0].slice(0, 3), ['1st', '0:11.20', 'Player 1']);
console.log('All tests passed');
