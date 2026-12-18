/* Study Cafe: shared online data (owner: ACCOUNTS agent).
   Things that belong to the whole class rather than one player: arcade high scores, sleeping students who closed
   their tab, the weekly focus board, saved whiteboard strokes. Every function is async and never throws: when
   the cafe runs without Supabase (inside Claude, offline, or as a guest) it falls back to this device's data.

   API:
     SC.cloud.online                      -> true when connected to Supabase and signed in
     SC.cloud.user                        -> { id, name } of the signed-in player, or null (guest)
     SC.cloud.submitScore(machine, game, score, name)  -> Promise<{ rank, best }>  (rank in that machine's top 10, or 0)
     SC.cloud.topScores(machine, game)    -> Promise<[{ name, score, at, mine }]>  best first, at most 10
     SC.cloud.sleepers()                  -> Promise<[{ uid, name, look, bed, decor, since }]>
     SC.cloud.weekly()                    -> Promise<[{ uid, name, minutes, fm, rank }]>
   machine = the arcade cabinet's id (interactable label or id), game = the game id shown on it.

   Scores: a signed-in player's score goes to the class board (Supabase keeps each player's best per machine + game);
   a guest's stays on this device and is shown among the class's; with no Supabase everything is local, as before.
   sleepers(): signed-in classmates asleep in this room (or quiet for 3+ minutes), seen in the last 14 days, most
   recent first, never yourself. weekly(): this week's top signed-in players (minutes this week, fm = total focus
   minutes, rank = focus rank index like presence 'rank'). Both are [] without Supabase.
   Used by js/account.js: SC.cloud._rpc(fn, args, ms), _setSession(token, user), board*(...) for the whiteboard. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  const K_SCORES = 'studycafe.v5.scores';
  const loadAll = () => { try { const o = JSON.parse(window.localStorage.getItem(K_SCORES) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
  const saveAll = (o) => { try { window.localStorage.setItem(K_SCORES, JSON.stringify(o)); } catch (e) { /* */ } };
  const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const machineOf = (m) => clean(m, 40) || 'arcade', gameOf = (g) => clean(g, 24);
  const keyOf = (machine, game) => machineOf(machine) + '|' + gameOf(game);
  const net = () => (SC.net && typeof SC.net.client === 'function' ? SC.net : null);
  const within = (p, ms) => new Promise((ok, bad) => {
    const t = setTimeout(() => bad(new Error('timeout')), ms);
    Promise.resolve(p).then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); bad(e); });
  });
  let token = '';

  // one Supabase function call -> its JSON answer, or { ok: false, error: 'network' | 'setup' | 'server' | 'offline' }
  async function rpc(fn, args, ms) {
    const n = net(); if (!n) return { ok: false, error: 'offline' };
    ms = ms || 9000;
    try {
      const c = await within(n.client(), ms);
      const r = await within(c.rpc(fn, args || {}), ms);
      if (r && !r.error) { cloud.reachable = true; return r.data; }
      const e = (r && r.error) || {}, st = +(r && r.status) || 0, code = String(e.code || '');
      if (code === 'PGRST202' || code === '42883' || st === 404) return { ok: false, error: 'setup' };   // schema.sql not installed
      return { ok: false, error: st ? 'server' : 'network' };
    } catch (e) { return { ok: false, error: 'network' }; }
  }
  const okRow = (r) => r && typeof r === 'object' && typeof r.uid === 'string' && /^[0-9a-f]{6,16}$/.test(r.uid);
  const rankOf = (fm) => { const a = SC.main && SC.main.api; try { return a && typeof a.rankOf === 'function' ? a.rankOf(fm) : 0; } catch (e) { return 0; } };
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function weekId() {                       // Monday of this week, like main.js
    const a = SC.main && SC.main.api, w = a && a.weekId;
    if (typeof w === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w)) return w;
    const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d);
  }

  /* ---- this device's scores (guests, offline, no Supabase) */
  function localAdd(machine, game, score, name) {
    const all = loadAll(), k = keyOf(machine, game);
    const rows = Array.isArray(all[k]) ? all[k].filter((r) => r && isFinite(+r.score)) : [];
    const row = { name: clean(name, 20) || 'You', score, at: Date.now(), mine: true };
    rows.push(row);
    rows.sort((a, b) => b.score - a.score || a.at - b.at);
    all[k] = rows.slice(0, 10); saveAll(all);
    return { row, rank: all[k].indexOf(row) + 1, best: all[k][0] ? all[k][0].score : score };
  }
  function localTop(machine, game) {
    const rows = loadAll()[keyOf(machine, game)];
    return Array.isArray(rows) ? rows.filter((r) => r && isFinite(+r.score)).slice(0, 10).map((r) => ({ name: clean(r.name, 20) || 'You', score: Math.floor(+r.score), at: +r.at || 0, mine: true })) : [];
  }

  const cloud = SC.cloud = {
    online: false,
    user: null,
    reachable: false,
    async submitScore(machine, game, score, name) {
      score = Math.max(0, Math.min(1e7, Math.floor(+score || 0)));
      if (token && net()) {
        const r = await rpc('cafe_submit_score', { p_token: token, p_machine: machineOf(machine), p_game: gameOf(game), p_score: score, p_name: clean(name, 20) || null });
        if (r && r.ok) { cloud.online = true; return { rank: Math.max(0, r.rank | 0), best: Math.max(+r.best || 0, score) }; }
        if (r && r.error === 'network') cloud.online = false;
        if (r && r.error === 'signed_out' && typeof cloud.onSignedOut === 'function') cloud.onSignedOut();
      }
      const loc = localAdd(machine, game, score, name);
      if (token || !net()) return { rank: loc.rank, best: loc.best };
      // a guest next to the class board: rank among the class's scores and this device's own
      const top = await cloud.topScores(machine, game);
      const i = top.findIndex((x) => x.mine && x.score === loc.row.score && x.at === loc.row.at);
      return { rank: i + 1, best: top.length ? Math.max(top[0].score, score) : score };
    },
    async topScores(machine, game) {
      const local = localTop(machine, game);
      if (!net()) return local;
      const rows = await rpc('cafe_top_scores', { p_machine: machineOf(machine), p_game: gameOf(game) });
      if (!Array.isArray(rows)) return local;
      const me = cloud.user && cloud.user.id;
      let list = rows.filter(okRow).map((r) => ({ name: clean(r.name, 20) || 'Classmate', score: Math.max(0, Math.floor(+r.score || 0)), at: +r.at || 0, mine: !!me && r.uid === me }));
      if (!me) list = list.concat(local);
      list.sort((a, b) => b.score - a.score || a.at - b.at);
      return list.slice(0, 10);
    },
    async sleepers() {
      if (!net()) return [];
      const rows = await rpc('cafe_sleepers', { p_room: SC.net.room || 'main' });
      if (!Array.isArray(rows)) return [];
      const me = cloud.user && cloud.user.id, obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : null);
      return rows.filter((r) => okRow(r) && r.uid !== me).slice(0, 30).map((r) => ({
        uid: r.uid, name: clean(r.name, 20) || 'Student', look: obj(r.look) || {},
        bed: typeof r.bed === 'string' ? r.bed.slice(0, 40) : null, decor: obj(r.decor), since: +r.since || 0,
      }));
    },
    async weekly() {
      if (!net()) return [];
      const rows = await rpc('cafe_weekly', { p_week_id: weekId() });
      if (!Array.isArray(rows)) return [];
      return rows.filter(okRow).slice(0, 20).map((r) => {
        const fm = Math.max(0, Math.floor(+r.fm || 0));
        return { uid: r.uid, name: clean(r.name, 20) || 'Student', minutes: Math.max(0, Math.min(10080, Math.floor(+r.minutes || 0))), fm, rank: rankOf(fm) };
      });
    },

    /* ---- whiteboard (js/account.js). board = '<room>:board' */
    async boardLoad(board) {                // -> { epoch, strokes: [{ id, uid, name, cs, t, enc }] } or null
      if (!net()) return null;
      const r = await rpc('cafe_strokes', { p_board: board }, 12000);
      if (!r || typeof r !== 'object' || !Array.isArray(r.strokes)) return null;
      return { epoch: Math.max(0, r.epoch | 0), strokes: r.strokes.filter((s) => s && okRow(s) && typeof s.enc === 'string' && isFinite(+s.t) && isFinite(+s.id)).slice(-1500) };
    },
    boardAdd(board, epoch, cs, t, enc, name) {
      if (!token) return Promise.resolve({ ok: false, error: 'signed_out' });
      return rpc('cafe_add_stroke', { p_token: token, p_board: board, p_epoch: epoch, p_cs: cs, p_t: t, p_enc: enc, p_name: clean(name, 20) || null });
    },
    boardDel(board, ids) {                  // ids = null: all of mine on that board
      if (!token) return Promise.resolve({ ok: false, error: 'signed_out' });
      return rpc('cafe_del_strokes', { p_token: token, p_board: board, p_ids: ids || null });
    },
    boardWipe(board, epoch) { return rpc('cafe_wipe_board', { p_board: board, p_epoch: epoch }); },

    /* ---- for js/account.js */
    _rpc: rpc,
    _setSession(t, user) { token = t || ''; cloud.user = user || null; cloud.online = !!(token && user); },
    _weekId: weekId,
  };
})(window.SC);
