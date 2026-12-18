/* Mock of the artifact `room` capability, installed only for #room tests. */
(function () {
  'use strict';
  if (location.hash !== '#room') return;
  const sent = []; window.__sent = sent;
  const P = (peer, sameTab, presence) => Object.freeze({ peer, by: null, isMe: sameTab, sameTab, kind: 'viewer', guest: false, presence: presence || {}, updatedAt: Date.now() });
  const meP = P('tab-me', true, {});
  const zoe = P('peer-zoe', false, { cafe: { v: 2, n: 'Zoe', l: { body: 'f', hair: 'afro', topC: '#3e5b47' }, x: 9.5, y: 7.5, s: 'sit', seat: 'c3', bed: null, d: 1, mode: 'c', rank: 3, fm: 200, m: 'first msg (should not show)', mt: 5, hold: 'latte', o: '' }, g: null });
  const evil = P('peer-evil', false, { cafe: { v: 2, n: '<img src=x onerror=alert(1)>' + 'x'.repeat(80), l: 'garbage', x: 'abc', y: 1e9, s: 'sit', seat: 'nope', bed: { a: 1 }, d: 99, mode: {}, rank: 1e9, fm: -5, m: 'z'.repeat(5000), mt: 1, hold: 'poison', o: 'latte' }, g: { t: 'zzz', k: 'chess', p: 'bad' } });
  const agent = Object.freeze(Object.assign({}, P('agent-1', false, { cafe: { n: 'Agent' } }), { kind: 'agent' }));
  let peersFn = null;
  const room = {
    presence(p) { sent.push(JSON.parse(JSON.stringify(p))); return Promise.resolve(); },
    peers() { return [meP, zoe, evil, agent]; },
    onPeers(fn) { peersFn = fn; setTimeout(() => fn({ peers: [meP, zoe, evil, agent], joined: [meP, zoe, evil, agent], left: [], updated: [] }), 0); return () => {}; },
    onConnection(fn) { setTimeout(() => fn(true), 0); return () => {}; },
    connected() { return true; },
    emit() { return Promise.resolve(); }, on() { return () => {}; },
  };
  window.__room = { update(p) { peersFn && peersFn({ peers: [], joined: [], left: [], updated: [p] }); }, leave(p) { peersFn && peersFn({ peers: [], joined: [], left: [p], updated: [] }); }, P };
  window.claude = { use: (n) => Promise.resolve(n === 'room' ? room : null) };
})();
