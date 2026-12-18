/* Study Cafe: voice (owner: VOICE agent).
   Proximity voice chat over WebRTC (signaling on a Supabase broadcast channel), mic/mute controls, speaking indicators.
   Registers with SC.mods.add('voice', { ...hooks }); see js/mods.js and PLAN.md. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods) return;
  SC.mods.add('voice', {});
})(window.SC);
