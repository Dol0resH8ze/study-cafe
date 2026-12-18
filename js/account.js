/* Study Cafe: account (owner: ACCOUNTS agent).
   Login screen (username + password, or play as a guest), cloud save for SC.store, SC.cloud on Supabase, sleepers who stay in bed after closing the tab.
   Registers with SC.mods.add('account', { ...hooks }); see js/mods.js and PLAN.md. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods) return;
  SC.mods.add('account', {});
})(window.SC);
