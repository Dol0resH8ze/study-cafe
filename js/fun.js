/* Study Cafe: fun (owner: FUN agent).
   - Arcade high score boards: every cabinet keeps its own top 10 per game (SC.cloud), shown over the arcade
     screen on the title and game over screens.
   - Sound choices next to the rain: a small mixer behind the #snd button (see js/ambience.js).
   - The power cut easter egg: a shared, rare blackout where only candles light the cafe.
   Registers with SC.mods.add('fun', { ...hooks }); see js/mods.js and PLAN.md. */
window.SC = window.SC || {};
(function (SC) {
  'use strict';
  if (!SC.mods) return;
  let api = null;
  const A = () => api || (SC.main && SC.main.api) || null;
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ================================ arcade high score boards ================================ */
  const board = { seq: 0, last: null };
  function playerName() {
    const a = A(), me = a && a.me;
    return (me && me.name) || (SC.cloud && SC.cloud.user && SC.cloud.user.name) || 'Player';
  }
  function boardNote() {
    if (SC.net && SC.cloud && !SC.cloud.online) return 'Sign in to put your score on the class board';
    if (!SC.net) return 'Scores saved on this device';
    return '';
  }
  function renderBoard(b, rows, hi, head) {
    b.textContent = '';
    const list = el('ol', 'arcb-l');
    if (!rows) list.append(el('li', 'arcb-e', 'Loading scores...'));
    else if (!rows.length) list.append(el('li', 'arcb-e', 'No scores yet. Be the first!'));
    else rows.slice(0, 10).forEach((r, k) => {
      const li = el('li', (k === hi ? 'new' : '') + (r.mine ? ' mine' : '') + (k === 0 ? ' gold' : ''));
      li.append(el('span', 'r', String(k + 1)), el('span', 'n', String(r.name || 'Player')), el('span', 's', String(Math.max(0, Math.floor(+r.score || 0)))));
      list.append(li);
    });
    b.append(el('div', 'arcb-h', head || 'Top 10 on this machine'), list);
    const note = boardNote();
    if (note) b.append(el('div', 'arcb-note', note));
    b.hidden = false;
  }
  // which row is the score that was just played (rank comes from the cloud; check it really is that score)
  function newRow(rows, res, score) {
    if (!(score > 0) || !Array.isArray(rows)) return -1;
    const k = res && res.rank > 0 ? res.rank - 1 : -1;
    if (k >= 0 && rows[k] && rows[k].score === score && rows[k].mine !== false) return k;
    return rows.findIndex((r) => r.mine && r.score === score);
  }
  function onArcade(ev) {
    const b = SC.arcade && SC.arcade.board;
    if (!b || !ev) return;
    if (ev.type === 'start' || ev.type === 'close') { board.seq++; b.hidden = true; b.textContent = ''; return; }
    if ((ev.type !== 'open' && ev.type !== 'over') || !SC.cloud) return;
    const seq = ++board.seq, machine = ev.machine || 'arcade', game = String(ev.id || ''), score = Math.max(0, Math.floor(+ev.score || 0));
    const still = () => seq === board.seq && SC.arcade.isOpen();
    renderBoard(b, null);
    const submit = ev.type === 'over' && score > 0;
    const p = submit ? Promise.resolve(SC.cloud.submitScore(machine, game, score, playerName())) : Promise.resolve(null);
    p.then((res) => Promise.resolve(SC.cloud.topScores(machine, game)).then((rows) => [Array.isArray(rows) ? rows : [], res]))
      .then(([rows, res]) => {
        board.last = { machine, game, score, res, rows };
        if (!still()) return;
        const hi = submit ? newRow(rows, res, score) : -1;
        renderBoard(b, rows, hi, hi >= 0 ? 'You made #' + (hi + 1) + ' on this machine!' : null);
      })
      .catch(() => { if (still()) renderBoard(b, [], -1, 'The score board is out of reach right now'); });
  }
  if (SC.arcade && typeof SC.arcade.on === 'function') SC.arcade.on(onArcade);

  /* ================================ module ================================ */
  SC.fun = SC.fun || {};
  SC.fun.board = board;
  SC.mods.add('fun', {
    init(a) { api = a; },
  });
})(window.SC);
