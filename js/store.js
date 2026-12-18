/* Study Cafe: the player's saved data (owner: ACCOUNTS agent).
   Everything a player keeps between visits (look, focus minutes, beans, streak, week, shop items, prefs, to-dos,
   goals, bed decor...) goes through SC.store, never straight to localStorage, so it can follow a signed-in
   player to any device.

   API (synchronous; values are strings for getRaw/setRaw, JSON for get/set):
     SC.store.getRaw(key)          -> string | null
     SC.store.setRaw(key, string)
     SC.store.get(key, fallback)   -> parsed JSON value, or fallback
     SC.store.set(key, value)      -> saves JSON.stringify(value)
     SC.store.remove(key)
     SC.store.onChange(fn)         -> fn(key) after any set/remove (also after a cloud load replaces everything)
     SC.store.ready()              -> Promise that resolves when the player's data is loaded (main.js boots after it)
   Keys are the existing 'studycafe.vN.*' names. New features use 'studycafe.v5.<feature>'.

   This version only uses localStorage (guest play). The accounts feature replaces the internals so that a
   signed-in player's keys load from and save to Supabase; the API stays the same. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  const subs = [];
  const notify = (k) => { for (const f of subs) { try { f(k); } catch (e) { console.warn(e); } } };
  const ls = {
    get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
    del(k) { try { window.localStorage.removeItem(k); } catch (e) { /* */ } },
  };
  SC.store = {
    getRaw(k) { return ls.get(String(k)); },
    setRaw(k, v) { ls.set(String(k), String(v)); notify(String(k)); },
    get(k, fb) { const s = ls.get(String(k)); if (s == null) return fb; try { return JSON.parse(s); } catch (e) { return fb; } },
    set(k, v) { ls.set(String(k), JSON.stringify(v)); notify(String(k)); },
    remove(k) { ls.del(String(k)); notify(String(k)); },
    onChange(fn) { if (typeof fn === 'function') subs.push(fn); },
    ready() { return Promise.resolve(); },
  };
})(window.SC);
