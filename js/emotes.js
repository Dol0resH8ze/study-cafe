/* Study Cafe: emotes (owner: CHARS agent).
   Emotes: wave, dance, high-five with someone nearby (and more), synced through presence.
   Registers with SC.mods.add('emotes', { ...hooks }); see js/mods.js and PLAN.md. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods) return;
  SC.mods.add('emotes', {});
})(window.SC);
