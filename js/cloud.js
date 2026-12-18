/* Study Cafe: shared online data (owner: ACCOUNTS agent).
   Things that belong to the whole class rather than one player: arcade high scores, sleeping students who closed
   their tab, the weekly focus board, saved whiteboard strokes. Every function is async and never throws: when
   the cafe runs without Supabase (inside Claude, offline, or as a guest) it falls back to this device's data.

   API:
     SC.cloud.online                      -> true when connected to Supabase and signed in
     SC.cloud.user                        -> { id, name } of the signed-in player, or null (guest)
     SC.cloud.submitScore(machine, game, score, name)  -> Promise<{ rank, best }>  (rank in that machine's top 10, or 0)
     SC.cloud.topScores(machine, game)    -> Promise<[{ name, score, at, mine }]>  best first, at most 10
     SC.cloud.sleepers()                  -> Promise<[{ uid, name, look, bed, decor, since }]>  (accounts fills it in)
     SC.cloud.weekly()                    -> Promise<[{ uid, name, minutes, rank }]>            (accounts fills it in)
   machine = the arcade cabinet's id (interactable label or id), game = the game id shown on it.

   This version keeps scores in localStorage only. The accounts feature replaces the internals with Supabase calls
   and keeps the same API. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  const K_SCORES = 'studycafe.v5.scores';
  const loadAll = () => { try { const o = JSON.parse(window.localStorage.getItem(K_SCORES) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
  const saveAll = (o) => { try { window.localStorage.setItem(K_SCORES, JSON.stringify(o)); } catch (e) { /* */ } };
  const keyOf = (machine, game) => String(machine).slice(0, 40) + '|' + String(game || '').slice(0, 24);
  SC.cloud = {
    online: false,
    user: null,
    async submitScore(machine, game, score, name) {
      score = Math.max(0, Math.floor(+score || 0));
      const all = loadAll(), k = keyOf(machine, game);
      const rows = Array.isArray(all[k]) ? all[k] : [];
      const row = { name: String(name || 'You').slice(0, 20), score, at: Date.now(), mine: true };
      rows.push(row);
      rows.sort((a, b) => b.score - a.score || a.at - b.at);
      all[k] = rows.slice(0, 10); saveAll(all);
      const rank = all[k].indexOf(row) + 1;
      return { rank, best: all[k][0] ? all[k][0].score : score };
    },
    async topScores(machine, game) {
      const rows = loadAll()[keyOf(machine, game)];
      return Array.isArray(rows) ? rows.slice(0, 10).map((r) => ({ name: r.name, score: r.score, at: r.at, mine: true })) : [];
    },
    async sleepers() { return []; },
    async weekly() { return []; },
  };
})(window.SC);
