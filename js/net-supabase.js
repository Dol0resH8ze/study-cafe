/* Study Cafe: multiplayer outside Claude. Outside a Claude artifact there is no window.claude 'room', so this file
   provides one with the same shape (presence, onPeers, onConnection, peers) on top of Supabase Realtime:
   - Realtime presence only says who is here (join / leave).
   - Each person's state is sent as a broadcast, at most ~4 times a second, and again when someone new joins.
   Loaded before main.js. Does nothing inside Claude or when js/config.js has no Supabase keys.
   Also exposes SC.net = { room, id, config, client() } so other features share one Supabase client:
   room = this cafe's room name, id = my peer id (the same id main.js knows me by), client() -> Promise<SupabaseClient>. */
(function () {
  'use strict';
  if (window.claude && typeof window.claude.use === 'function') return;
  const cfg = window.CAFE_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
  const qs = new URLSearchParams(location.search);
  const roomName = String(qs.get('room') || cfg.room || 'main').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'main';
  const myId = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const MIN_GAP = 250;

  function loadLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve(window.supabase);
    return new Promise((ok, bad) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
      s.onload = () => (window.supabase && window.supabase.createClient ? ok(window.supabase) : bad(new Error('supabase-js missing')));
      s.onerror = () => bad(new Error('could not load supabase-js'));
      document.head.append(s);
    });
  }

  // One shared Supabase client for the whole page: the room below, accounts (SC.cloud / SC.store) and voice chat.
  let clientP = null;
  // (a failed load is not remembered, so saving can pick up again once the connection is back)
  const getClient = () => clientP || (clientP = loadLib().then((lib) => lib.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { realtime: { params: { eventsPerSecond: 20 } } }))
    .catch((e) => { clientP = null; throw e; }));
  window.SC = window.SC || {};
  window.SC.net = { room: roomName, id: myId, config: cfg, client: getClient };

  async function makeRoom() {
    const client = await getClient();
    const ch = client.channel('studycafe:' + roomName, { config: { broadcast: { self: false }, presence: { key: myId } } });
    const peerCbs = [], connCbs = [], here = new Set();
    let last = null, lastAt = 0, timer = null, live = false;
    const emit = (c) => { for (const f of peerCbs) try { f(c); } catch (e) { console.warn(e); } };
    const conn = (v) => { live = v; for (const f of connCbs) try { f(v); } catch (e) { console.warn(e); } };
    const send = () => {
      timer = null;
      if (!live || !last) return;
      lastAt = Date.now();
      ch.send({ type: 'broadcast', event: 'p', payload: { id: myId, p: last } }).catch(() => {});
    };
    const queue = (now) => {
      if (timer) return;
      const wait = now ? 0 : Math.max(0, MIN_GAP - (Date.now() - lastAt));
      timer = setTimeout(send, wait);
    };
    ch.on('broadcast', { event: 'p' }, (m) => {
      const d = m && m.payload; if (!d || typeof d.id !== 'string' || d.id === myId) return;
      emit({ joined: [], updated: [{ peer: d.id, presence: d.p, kind: 'viewer' }], left: [] });
    });
    ch.on('presence', { event: 'join' }, (m) => {
      const k = m && m.key; if (!k || k === myId) return;
      here.add(k);
      setTimeout(() => queue(true), 150 + Math.random() * 400);     // let the newcomer see us
    });
    ch.on('presence', { event: 'leave' }, (m) => {
      const k = m && m.key; if (!k || k === myId) return;
      const st = ch.presenceState(); if (st && st[k] && st[k].length) return;   // another tab of theirs is still here
      here.delete(k);
      emit({ joined: [], updated: [], left: [{ peer: k }] });
    });
    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try { await ch.track({ at: Date.now() }); } catch (e) { /* */ }
        conn(true); queue(true);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') conn(false);
    });
    window.addEventListener('pagehide', () => { try { ch.untrack(); client.removeChannel(ch); } catch (e) { /* */ } });
    setTimeout(() => emit({ joined: [{ peer: myId, presence: null, sameTab: true, kind: 'viewer' }], updated: [], left: [] }), 0);
    return {
      presence(p) { last = p; queue(false); return Promise.resolve(); },
      onPeers(cb) { peerCbs.push(cb); },
      onConnection(cb) { connCbs.push(cb); if (live) cb(true); },
      peers() { return Promise.resolve([{ peer: myId, presence: null, sameTab: true, kind: 'viewer' }]); },
    };
  }
  let roomP = null;
  window.claude = { use: (name) => (name === 'room' ? (roomP || (roomP = makeRoom().catch((e) => { console.warn('[net] ' + e.message); return null; }))) : Promise.resolve(null)) };
})();
