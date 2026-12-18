/* Study Cafe: feature modules ("mods").
   A feature file registers itself with SC.mods.add('name', { ...hooks }) and main.js calls the hooks at fixed
   points, so features can live in their own files instead of growing main.js. Every hook is optional and every
   call is guarded: a mod that throws is logged once ("[mod name.hook]") and the game keeps running.

   Hooks main.js calls (see PLAN.md for the full list and arguments):
     init(api)                      once at boot, after the world, barista and bots exist (api = SC.main.api)
     enter(me)                      the player walked into the cafe for the first time this session
     step(dt)                       every simulation step (dt seconds)
     drawables(list, state)         push { d, layer, draw(bctx) } world sprites into the depth-sorted draw list
     worldState(state)              add fields to the state object main passes to SC.world.drawables
     lighting(bctx, view)           after the world's lighting, in buffer space (world pixels, camera transform set)
     aboveHead(e, ctx, sx, u, top)  crisp overlay stacked above a character's name tag (top = y of the stack so
                                    far, u = device pixel ratio); draw upward from top and return the new top
     overlay(ctx)                   crisp full-resolution overlay drawn after name tags and bubbles
     presence(c)                    add small fields to my presence payload c (the 'cafe' object; keep it tiny)
     peer(e, d, pres)               a peer's presence arrived (e = their entity, d = their 'cafe' object)
     peerLeft(e, ghost)             a peer left (ghost = the entity that walks them to bed, if any)
     hit(wx, wy, consider)          offer click targets: consider({ type: 'mod', depth, pri, act() { ... } })
     interact(item)                 the player reached an interactable; return true if this mod handled it
     key(k, ev)                     a key press while not typing; return true if handled
     escape()                       Escape was pressed; return true if this mod closed something
     pickBed(e)                     choose a bed for e when logging off; return a bed or null
     slept(e) / woke(e)             the player fell asleep in bed / woke up
     card(e)                        the person card for e is opening (add rows to #pcard before it is placed)
     wbStroke(stroke) / wbUndo(stroke) / wbMine() / wbWipe()   whiteboard changes (used to save strokes)
     boardKey() / boardRows(rows)   extra rows for the weekly board (the class board when signed in)
     focusTimer()                   a shared timer that replaces the pomodoro: { phase, left, label }
     soundButton(btn)               take over the #snd button (fun.js: the sound mixer); return true to stop main's rain toggle
*/
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  const list = [];
  const warned = new Set();
  function warn(tag, e) {
    if (warned.has(tag)) return; warned.add(tag);
    try { console.error('[mod ' + tag + '] ' + (e && e.stack || e)); } catch (_) { /* */ }
  }
  SC.mods = {
    list,
    add(name, mod) {
      if (!mod || typeof mod !== 'object') return;
      mod.name = String(name || 'mod');
      list.push(mod);
      return mod;
    },
    get(name) { return list.find((m) => m.name === name) || null; },
    // run a hook on every mod
    call(hook, ...args) {
      for (const m of list) {
        const f = m[hook];
        if (typeof f !== 'function') continue;
        try { f.apply(m, args); } catch (e) { warn(m.name + '.' + hook, e); }
      }
    },
    // run a hook until one returns something truthy; returns that value (or null)
    first(hook, ...args) {
      for (const m of list) {
        const f = m[hook];
        if (typeof f !== 'function') continue;
        try { const r = f.apply(m, args); if (r) return r; } catch (e) { warn(m.name + '.' + hook, e); }
      }
      return null;
    },
    // thread a value through every mod (used for aboveHead's running 'top')
    reduce(hook, value, ...args) {
      for (const m of list) {
        const f = m[hook];
        if (typeof f !== 'function') continue;
        try { const r = f.apply(m, args.concat([value])); if (typeof r === 'number' && isFinite(r)) value = r; } catch (e) { warn(m.name + '.' + hook, e); }
      }
      return value;
    },
    warn,
  };
})(window.SC);
