/* Study Cafe: house (owner: WORLD agent).
   House features outside world.js: the secret attic stairs and bed decorating.
   Registers with SC.mods.add('house', { ...hooks }); see js/mods.js and PLAN.md.

   The attic: a library bookcase with one book sticking out. The first click pulls the book, the bookcase swings open
   and you climb a narrow staircase (the discovery is saved in SC.store 'studycafe.v5.attic'). Once you know, the
   bookcase stands ajar for you and swings wide when someone goes through; everyone else just sees people slip behind
   it. Upstairs, "Stairs down" brings you back. Floors and the stairs themselves are in world.js and main.js. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods) return;
  const K_ATTIC = 'studycafe.v5.attic';
  let api = null, known = false, openT = -1e9, climbAt = 0;
  const store = () => SC.store || null;
  const portal = () => { const w = SC.world; return w && Array.isArray(w.portals) && w.portals[0] ? w.portals[0] : null; };
  function loadKnown() { const s = store(), v = s ? s.get(K_ATTIC, null) : null; known = !!(v && v.found); }
  function goUp() {
    const p = portal(), me = api && api.me; if (!p || !me) return false;
    openT = api.clock;
    if (!api.routeTo(me, p.b[0], p.b[1], null)) { api.toast('The stairs are blocked right now.'); return false; }
    return true;
  }
  function goDown() {
    const p = portal(), me = api && api.me; if (!p || !me) return false;
    return api.routeTo(me, p.a[0] + 1, p.a[1], null);           // step out in front of the bookcase
  }
  const attic = {
    get known() { return known; },
    discover() {
      if (!known) { known = true; const s = store(); if (s) s.set(K_ATTIC, { found: Date.now() }); }
    },
    goUp, goDown,
  };

  SC.house = attic;
  SC.mods.add('house', {
    init(a) {
      api = a; loadKnown();
      const s = store(); if (s && typeof s.onChange === 'function') s.onChange((k) => { if (!k || k === K_ATTIC) loadKnown(); });
    },
    interact(it) {
      if (!it || !api || !api.me) return false;
      if (it.kind === 'secret') {
        if (!known) {
          attic.discover(); openT = api.clock; climbAt = api.clock + 1.2;     // let the shelf swing open first
          api.toast('One book sticks out. You pull it… and the bookcase swings open onto a narrow staircase!');
          api.say(api.me, 'whoa…');
          return true;
        }
        goUp(); return true;
      }
      if (it.kind === 'stairs') { goDown(); return true; }
      return false;
    },
    step() {
      if (climbAt && api && api.clock >= climbAt) { climbAt = 0; goUp(); }
    },
    escape() { if (climbAt) { climbAt = 0; return true; } return false; },
    worldState(st) {
      // for people who know the secret the bookcase stands ajar, and swings wide while someone goes through it
      let s = 0;
      if (known && api) {
        s = 0.3;
        const p = portal();
        if (api.clock - openT < 2.6) s = 1;
        else if (p) for (const e of api.ents.values()) { if (e.hopOut != null || Math.hypot(e.x - p.a[0] - 0.5, e.y - p.a[1] - 0.5) < 1.2) { s = 1; break; } }
      }
      st.secret = s;
    },
  });
})(window.SC);
