// End-to-end check of supabase/schema.sql through the real supabase-js against the local stack (test/accounts/README.md).
// usage: SUPABASE_JS=/path/to/node_modules/@supabase/supabase-js/dist/main/index.js node test/accounts/rpc-test.mjs [apiUrl]
const lib = await import(process.env.SUPABASE_JS || '@supabase/supabase-js');
const createClient = lib.createClient || (lib.default && lib.default.createClient);
const URL_ = process.argv[2] || 'http://127.0.0.1:54321';
const sb = createClient(URL_, 'sb_publishable_localtest', { auth: { persistSession: false } });
let fails = 0;
const ok = (cond, label, extra) => { if (cond) console.log('ok   ' + label); else { fails++; console.log('FAIL ' + label + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); } };
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) return { error }; return data; };
const uname = 'tester_' + Math.random().toString(36).slice(2, 8);

// accounts
const su = await rpc('cafe_signup', { p_username: uname, p_password: 'hunter22', p_data: { 'studycafe.v3.beans': '{"b":42,"m":40}', 'studycafe.v2.char': '{"name":"Tess"}' } });
ok(su.ok && su.token && su.user && /^[0-9a-f]{10}$/.test(su.user.id) && su.user.name === uname, 'signup returns token + user', su);
ok(su.data && su.data['studycafe.v3.beans'] === '{"b":42,"m":40}', 'signup keeps the guest progress');
const tok = su.token, pid = su.user.id;
ok((await rpc('cafe_signup', { p_username: uname.toUpperCase(), p_password: 'hunter22' })).error === 'taken', 'usernames are case-insensitive');
ok((await rpc('cafe_signup', { p_username: 'no spaces', p_password: 'hunter22' })).error === 'bad_username', 'bad username');
ok((await rpc('cafe_signup', { p_username: 'x'.repeat(21), p_password: 'hunter22' })).error === 'bad_username', 'username too long');
ok((await rpc('cafe_signup', { p_username: 'okname_' + Math.random().toString(36).slice(2, 6), p_password: '12345' })).error === 'short_password', 'short password');
ok((await rpc('cafe_signup', { p_username: 'okname_' + Math.random().toString(36).slice(2, 6), p_password: 'secret', p_data: { 'k': 5 } })).error === 'bad_value', 'signup data must be text values');
const li = await rpc('cafe_login', { p_username: uname.toUpperCase(), p_password: 'hunter22' });
ok(li.ok && li.token && li.token !== tok && li.data['studycafe.v2.char'] === '{"name":"Tess"}', 'login (any case) returns a new token and the saved data');
ok((await rpc('cafe_login', { p_username: uname, p_password: 'nope!!' })).error === 'bad_login', 'wrong password');
ok((await rpc('cafe_login', { p_username: 'nobody_here_x', p_password: 'nope!!' })).error === 'bad_login', 'unknown user looks the same');
const me = await rpc('cafe_me', { p_token: tok });
ok(me.ok && me.user.id === pid && me.data['studycafe.v3.beans'], 'me');
ok((await rpc('cafe_me', { p_token: 'x'.repeat(48) })).error === 'signed_out', 'unknown token is signed out');

// save
let r = await rpc('cafe_save', { p_token: tok, p_data: { 'studycafe.v3.beans': '{"b":50,"m":48}', 'studycafe.v5.todo': '[1,2]' } });
ok(r.ok && r.rev >= 2, 'save patch', r);
r = await rpc('cafe_save', { p_token: tok, p_data: { 'studycafe.v5.todo': null } });
const me2 = await rpc('cafe_me', { p_token: tok });
ok(r.ok && !('studycafe.v5.todo' in me2.data) && me2.data['studycafe.v3.beans'] === '{"b":50,"m":48}' && me2.data['studycafe.v2.char'], 'null removes a key, other keys stay');
ok((await rpc('cafe_save', { p_token: tok, p_data: { 'big': 'x'.repeat(70000) } })).error === 'too_big', 'save over 64 KB is refused');
ok((await rpc('cafe_save', { p_token: tok, p_data: { 'bad key!': 'x' } })).error === 'bad_key', 'bad key refused');
ok((await rpc('cafe_save', { p_token: tok, p_data: [1, 2] })).error === 'bad_data', 'array refused');
ok((await rpc('cafe_save', { p_token: 'nope'.repeat(10), p_data: {} })).error === 'signed_out', 'save needs a session');

// heartbeat + sleepers + weekly
const room = 'rt' + Math.random().toString(36).slice(2, 7);
const week = '2026-12-14';
r = await rpc('cafe_heartbeat', { p_token: tok, p_info: { room, name: 'Tess\u0007 the\n great', look: { hair: 'bob' }, asleep: false, bed: 'bed-3', decor: { bed: 'bed-3', blanket: 'red', poster: 'cat' }, week, wm: 95, fm: 400 } });
ok(r.ok, 'heartbeat', r);
let sl = await rpc('cafe_sleepers', { p_room: room });
ok(Array.isArray(sl) && sl.length === 0, 'awake and fresh: not a sleeper', sl);
await rpc('cafe_heartbeat', { p_token: tok, p_info: { room, name: 'Tess', look: { hair: 'bob' }, asleep: true, bed: 'bed-3', decor: { bed: 'bed-3', blanket: 'red', poster: 'cat' }, week, wm: 95, fm: 400 } });
sl = await rpc('cafe_sleepers', { p_room: room });
ok(sl.length === 1 && sl[0].uid === pid && sl[0].name === 'Tess' && sl[0].bed === 'bed-3' && sl[0].decor.blanket === 'red' && sl[0].look.hair === 'bob' && sl[0].since > 1.7e12, 'asleep: listed with bed, decor, look', sl);
ok((await rpc('cafe_sleepers', { p_room: 'otherroom' })).length === 0, 'sleepers are per room');
const wk = await rpc('cafe_weekly', { p_week_id: week });
ok(Array.isArray(wk) && wk.some((x) => x.uid === pid && x.minutes === 95 && x.fm === 400 && x.name === 'Tess'), 'weekly board', wk);
ok((await rpc('cafe_weekly', { p_week_id: 'bad' })).length === 0, 'weekly with a bad week id is empty');
r = await rpc('cafe_heartbeat', { p_token: tok, p_info: { room, name: 'x'.repeat(50), look: { junk: 'y'.repeat(3000) }, wm: 99999, fm: -5, week } });
const wk2 = await rpc('cafe_weekly', { p_week_id: week });
const mine = wk2.find((x) => x.uid === pid);
ok(r.ok && mine && mine.name.length === 20 && mine.minutes >= 97 && mine.minutes <= 98 && mine.fm === 0, 'heartbeat caps name; week minutes grow no faster than time', mine);
ok((await rpc('cafe_wipe_board', { p_board: 'nothing-here-' + uname, p_epoch: 3 })).epoch === 0, 'wiping an unknown board creates nothing');

// scores
const mach = 'cab-' + Math.random().toString(36).slice(2, 6);
r = await rpc('cafe_submit_score', { p_token: tok, p_machine: mach, p_game: 'snake', p_score: 120, p_name: 'Tess' });
ok(r.ok && r.rank === 1 && r.best === 120 && r.improved, 'first score ranks 1', r);
r = await rpc('cafe_submit_score', { p_token: tok, p_machine: mach, p_game: 'snake', p_score: 80, p_name: 'Tess' });
ok(r.ok && r.rank === 0 && r.best === 120 && !r.improved, 'a lower score keeps the best', r);
const tok2 = (await rpc('cafe_signup', { p_username: uname + 'b', p_password: 'hunter22' })).token;
r = await rpc('cafe_submit_score', { p_token: tok2, p_machine: mach, p_game: 'snake', p_score: 300, p_name: 'Bo' });
ok(r.ok && r.rank === 1 && r.best === 300, 'second player takes first place', r);
r = await rpc('cafe_submit_score', { p_token: tok, p_machine: mach, p_game: 'snake', p_score: 150, p_name: 'Tess' });
ok(r.ok && r.rank === 2 && r.best === 300 && r.improved, 'improving moves to 2nd', r);
let top = await rpc('cafe_top_scores', { p_machine: mach, p_game: 'snake' });
ok(top.length === 2 && top[0].name === 'Bo' && top[0].score === 300 && top[1].score === 150 && top[1].uid === pid && top[0].at > 1.7e12, 'top scores best first, one row per player', top);
ok((await rpc('cafe_top_scores', { p_machine: mach, p_game: 'maze' })).length === 0, 'scores are per game');
ok((await rpc('cafe_submit_score', { p_token: tok, p_machine: mach, p_game: 'snake', p_score: 99999999 })).error === 'bad_score', 'absurd score refused');
ok((await rpc('cafe_submit_score', { p_token: 'nope'.repeat(10), p_machine: mach, p_game: 'snake', p_score: 5 })).error === 'signed_out', 'scores need a session');

// whiteboard
const board = 'wb:' + room;
let st = await rpc('cafe_strokes', { p_board: board });
ok(st.epoch === 0 && st.strokes.length === 0, 'new board is empty at epoch 0', st);
const a1 = await rpc('cafe_add_stroke', { p_token: tok, p_board: board, p_epoch: 0, p_cs: 3, p_t: 700000001, p_enc: 'ABAC', p_name: 'Tess' });
const a2 = await rpc('cafe_add_stroke', { p_token: tok2, p_board: board, p_epoch: 0, p_cs: 0, p_t: 700000002, p_enc: 'BBBC', p_name: 'Bo' });
ok(a1.ok && a2.ok && a2.id > a1.id, 'add strokes', [a1, a2]);
st = await rpc('cafe_strokes', { p_board: board });
ok(st.strokes.length === 2 && st.strokes[0].uid === pid && st.strokes[0].enc === 'ABAC' && st.strokes[0].cs === 3 && st.strokes[0].t === 700000001 && st.strokes[1].name === 'Bo', 'list strokes', st);
ok((await rpc('cafe_add_stroke', { p_token: tok, p_board: board, p_epoch: 0, p_cs: 3, p_t: 1, p_enc: 'ABA' })).error === 'bad_stroke', 'odd-length points refused');
ok((await rpc('cafe_add_stroke', { p_token: tok, p_board: board, p_epoch: 0, p_cs: 99, p_t: 1, p_enc: 'ABAC' })).error === 'bad_stroke', 'bad colour refused');
r = await rpc('cafe_del_strokes', { p_token: tok2, p_board: board, p_ids: [a1.id] });
ok(r.ok && r.deleted === 0, 'cannot delete someone else\'s stroke', r);
r = await rpc('cafe_del_strokes', { p_token: tok, p_board: board, p_ids: [a1.id] });
ok(r.ok && r.deleted === 1, 'undo deletes my stroke', r);
await rpc('cafe_add_stroke', { p_token: tok, p_board: board, p_epoch: 0, p_cs: 1, p_t: 700000003, p_enc: 'ACAD' });
await rpc('cafe_add_stroke', { p_token: tok, p_board: board, p_epoch: 0, p_cs: 1, p_t: 700000004, p_enc: 'ADAE' });
r = await rpc('cafe_del_strokes', { p_token: tok, p_board: board, p_ids: null });
st = await rpc('cafe_strokes', { p_board: board });
ok(r.ok && r.deleted === 2 && st.strokes.length === 1 && st.strokes[0].name === 'Bo', 'clear mine removes all of mine only', st);
r = await rpc('cafe_wipe_board', { p_board: board, p_epoch: 5 });
st = await rpc('cafe_strokes', { p_board: board });
ok(r.ok && r.epoch === 1 && st.epoch === 1 && st.strokes.length === 0, 'wipe: epoch goes up one step, strokes gone', [r, st]);
r = await rpc('cafe_wipe_board', { p_board: board, p_epoch: 1 });
ok(r.ok && r.epoch === 1, 'wiping again at the same epoch is a no-op', r);
r = await rpc('cafe_add_stroke', { p_token: tok, p_board: board, p_epoch: 0, p_cs: 1, p_t: 700000005, p_enc: 'AEAF' });
ok(r.error === 'stale' && r.epoch === 1, 'a stroke from before the wipe is refused as stale', r);
r = await rpc('cafe_add_stroke', { p_token: tok, p_board: board, p_epoch: 3, p_cs: 1, p_t: 700000006, p_enc: 'AFAG' });
st = await rpc('cafe_strokes', { p_board: board });
ok(r.ok && st.epoch === 3 && st.strokes.length === 1, 'a stroke from a newer epoch moves the board forward', st);

// helpers are not exposed, tables are not readable
const h = await sb.rpc('cafe__uid', { p_token: tok });
ok(!!h.error, 'internal helper is not callable', h.error && h.error.message);
const t = await sb.from('cafe_users').select('*');
ok(!!t.error || (Array.isArray(t.data) && t.data.length === 0), 'cafe_users is not readable', t.error && t.error.message);

// lockout: 10 wrong passwords in a row lock the username for 5 minutes
let last;
for (let k = 0; k < 10; k++) last = await rpc('cafe_login', { p_username: uname + 'b', p_password: 'wrong-' + k });
ok(last.error === 'locked' && last.wait === 300, '10th wrong password locks', last);
r = await rpc('cafe_login', { p_username: uname + 'b', p_password: 'hunter22' });
ok(r.error === 'locked' && r.wait > 0 && r.wait <= 300, 'even the right password waits while locked', r);

// logout
r = await rpc('cafe_logout', { p_token: tok });
ok(r.ok && (await rpc('cafe_me', { p_token: tok })).error === 'signed_out', 'logout ends the session');
ok((await rpc('cafe_me', { p_token: li.token })).ok, 'the other session still works');

console.log(fails ? 'FAILURES: ' + fails : 'ALL OK');
process.exit(fails ? 1 : 0);
