# Study Cafe v2 — build contract

A browser "virtual study cafe" for a university class. Isometric pixel-art world, original art
(genre: isometric pixel-art life sim; realistic adult proportions, muted naturalistic palette).
Do NOT copy or imitate any specific existing game's sprites, tiles, UI or name. Original art only.

It ships as a claude.ai artifact (a sandboxed iframe). Rules that apply to every file:
- Plain classic scripts, no build step, no ES modules. Everything hangs off `window.SC`.
- External scripts only from cdnjs.cloudflare.com (pinned exact version). No fetch to other hosts.
- No alert/confirm/prompt, no window.open, no microphone/camera, no WebRTC.
- localStorage may throw: wrap in try/catch.
- Text that came from other players goes in via textContent / canvas fillText, never innerHTML.
- Wrap each file in an IIFE, `'use strict'`, no globals except `SC.*`.

## Files and owners
```
index.html          integrator/main    shell, HUD DOM, overlays, script tags
css/style.css       main
js/core.js          integrator (DONE — read it, don't edit)
js/chars.js         CHARS agent
js/world.js         WORLD agent
js/games.js         GAMES agent
js/main.js          MAIN agent
test/*.html         each agent its own test pages (test/chars.html, test/world.html, ...)
```
Load order in index.html: core.js, chars.js, world.js, games.js, main.js. Modules must not call
each other at load time (only from functions invoked later), except reading `SC.TW` etc. from core.

## Coordinates (from core.js)
- World tiles (i,j). Continuous world position (x,y) in tile units; tile (i,j) spans [i,i+1)×[j,j+1).
- `SC.iso(x,y,z)` → integer world-pixel [px,py]. TW=48, TH=24. z = pixels up.
- World +x is screen down-right, +y is screen down-left.
- Screen directions 0..7 = S,SW,W,NW,N,NE,E,SE (0 = facing the viewer). `SC.dirFromWorld(dx,dy)`.
- World facing letters N/E/S/W map to screen dirs with `SC.FACE` (S→1 SW, E→7 SE, N→5 NE, W→3 NW).
- Heights: `SC.Z` (seat 12, sofa 11, table 20, counter 26, bed 13, wall 72, wallCut 8, person 48).

## Rendering model (owned by MAIN)
- Everything is drawn into a low-res buffer canvas at WORLD-PIXEL resolution (1 world px = 1 buffer px),
  `imageSmoothingEnabled = false`, then scaled to the screen by an integer factor (default 2, zoom 1–4)
  with nearest-neighbour. That is what makes it look pixelated. So: draw at integer coords, use
  `SC.px.poly/box/rect/ellipse` (crisp, no anti-aliasing), never anti-aliased arcs/lines/text in the world.
- Name labels, chat bubbles, UI are drawn by MAIN on the full-res screen canvas / DOM (crisp text).
- Depth sorting: every sprite is a drawable `{d, layer, draw(ctx)}`; MAIN sorts by `d`, then `layer`.
  - A thing on tile (i,j) has `d = i + j + 1` (tile centre sum). Multi-tile objects use their front-most
    tile (largest i+j). Characters standing at (x,y) have `d = x + y`, `layer 1`.
  - World objects use `layer 0`. Parts that must cover a seated person (e.g. a chair back on the side
    facing the viewer, the front of a table) use the same `d` with `layer 2`.
  - Seated person: `d` = seat tile's `i+j+1`, `layer 1`.

## CHARS agent → `SC.chars`
```
SC.chars.OPTIONS : [{ key, label, type: 'choice'|'color', values: [{id,label}] | ['#rrggbb',...] }]
   keys must include at least: body ('m','f'), skin, hair (style), hairC, top (style), topC,
   bottom (style incl. pants/shorts/skirt), botC, shoes (colour), acc (none/glasses/headphones/beanie/cap ...)
SC.chars.randomLook() -> look         // plain JSON object, < 400 bytes
SC.chars.cleanLook(anything) -> look  // sanitise untrusted input to a valid look (defaults for bad values)
SC.chars.drawCharacter(ctx, look, px, py, opts)
   px,py   integer world-pixel ground point: the feet for standing; the point on the floor under the
           seat centre for sitting.
   opts.pose   'stand' | 'sit'
   opts.dir    0..7 screen direction
   opts.moving bool  (stand + moving = walk cycle)
   opts.t      seconds, monotonically increasing per character (drives walk cycle / idle breathing)
   opts.seatZ  seat height in px when pose==='sit' (hips sit at py - seatZ, thighs go forward in the
               facing direction, lower legs down to the floor — must look really seated, not hovering)
   opts.holding null | 'cup' | 'book'
   opts.alpha  optional 0..1
SC.chars.drawLying(ctx, look, px, py, opts)
   px,py   world-pixel point on the FLOOR under the centre of the pillow/head
   opts.dir  'S' | 'E'  world direction the feet point (bed runs along +y or +x for 2 tiles)
   opts.z    mattress top height in px (SC.Z.bed)
   opts.t    seconds (slow breathing)
   opts.blanket  colour hex or null (default: a muted version of look.topC)
   Draws head (eyes closed) on the pillow and the body lying along dir under a blanket ~1.5 tiles long.
```
Character size ~46–50 px tall standing, ~7 heads tall (realistic adult proportions, NOT chibi).
1 px dark outline, light from upper-left, 2–3 tone shading. 8 directions (mirroring allowed: SW=mirror SE,
W=mirror E, NW=mirror NE). Walk cycle ≥ 4 frames. Body 'm'/'f' visibly different build. Cache rendered
frames per (look, dir, frame, pose) with `SC.px.sprite` for speed (key on JSON of look).

## WORLD agent → `SC.world`
```
SC.world.W, SC.world.H                 map size in tiles
SC.world.walkable(i,j) -> bool         (seats, beds, furniture, walls are NOT walkable)
SC.world.zoneAt(x,y) -> {id, name, quiet}   ids: 'cafe','library','arcade','tabletop','dorm','hall'
SC.world.spawn -> [x,y]                world coords of entrance
SC.world.seats : [{ id, i, j, kind: 'chair'|'armchair'|'sofa'|'stool'|'beanbag',
                    facing: 'N'|'E'|'S'|'W', seatZ, approach: [i,j] (walkable neighbour),
                    table: { x, y, z } | null   // world point on the table surface in front of sitter
                    study: bool                  // counts as a study seat (cafe tables, library desks)
                    gameTable: tableId | null }]
SC.world.beds  : [{ id, i, j, dir: 'S'|'E', approach: [i,j] }]   // head tile (i,j), 2 tiles long
SC.world.gameTables : [{ id, i, j, seats: [seatIdA, seatIdB] }]  // in the 'tabletop' room, ≥ 4
SC.world.barista : { home:[x,y], machine:[x,y], till:[x,y], orderSpot:[i,j], counter:{i,j} }
        // barista points are on staff-only tiles behind the counter, connected by straight lines;
        // orderSpot is the walkable tile a customer stands on in front of the till.
SC.world.interactables : [{ id, i, j, kind, label, approach:[i,j] }]  // arcade cabinets, TVs, bookshelves... (optional)
SC.world.drawFloor(ctx, view)          view = {x0,y0,x1,y1} visible world-pixel rect. Floors + rugs. Cache!
SC.world.drawables(ctx, now, state) -> [{d, layer, draw}]   walls, furniture, decor, beds (with sleepers)
SC.world.drawLighting(ctx, now, view)  warm light pools / window light / lamp glows, after sprites
   state = {
     viewer: {x,y} | null,            // local player position, for wall cut-away
     sitters: Map seatId -> { studying: bool, item: 'cup'|null },   // draw laptop/books/cup on the table
     sleepers: Map bedId -> { look }, // call SC.chars.drawLying inside the bed drawable, between
                                      // mattress and blanket/footboard, so the person is IN the bed
     games: Map tableId -> { kind: 'chess'|'checkers' }   // draw a small board on that table
   }
```
World content: rooms connected by a hall/doorways: Cafe (counter with till, espresso machine, pastry
case, menu board, tables + chairs, sofa corner), Library (tall shelves, study desks with lamps, reading
armchairs, quiet), Gaming room / arcade (TVs with consoles, couches/beanbags, arcade cabinets), Table
games room (≥4 game tables, each with exactly 2 facing seats, plus shelves of board games), Dorm
(≥10 beds, nightstands, soft light). Warm vibe: lots of plants (pots, hanging, tall), rugs, wood floors,
warm lamps, string lights, windows with warm light. Walls: back walls full height (SC.Z.wall); walls that
would hide the viewer (south/east of the viewer and near) render cut down to SC.Z.wallCut, genre-style.
Map roughly 40–48 × 30–36 tiles. Everything reachable (verify with BFS in the test page).

## GAMES agent → `SC.games`
Chess and checkers at the table-games room tables. Needs a second human to play.
```
const g = SC.games.create({
  me: () => myPeerId,                     // string
  nameOf: (peerId) => displayName,
  canPlay: () => true|false,              // false in focus mode -> UI says "switch to chill mode"
  onChange: () => {},                     // call when myPresence() changed -> main republishes
  toast: (text) => {},
  panel: HTMLElement                      // container the game UI renders into (main shows/hides it)
});
g.myPresence() -> small JSON (< 1.5 KB) or null   // published under presence key 'g'
g.ingest(peerId, presenceG)               // called for every peer's 'g' (null when they left)
g.sit(tableId, seatIndex)                 // local player sat at seat 0/1 of tableId -> open panel
g.stand()                                 // local player left the seat -> close panel, forfeit/leave
g.watch(tableId) / g.close()              // spectate a table / close panel
g.tableKinds() -> Map tableId -> {kind}   // for world rendering
g.isBusy() -> bool                        // in an active game
```
Sync: there is NO server and no reliable messaging. Each player publishes the game they are in
through presence: `{t: tableId, id: gameId, k: 'chess'|'checkers', p: [peerA, peerB|null], seq, s: state, r: result|null}`.
Merge rule: for a table, the copy with the highest `seq` wins (tie → lowest gameId string). A move is
made by the player whose turn it is: they apply it locally, bump seq, republish. Validate every move
received (untrusted). Flow: sit at a game table → "Start chess" / "Start checkers" → waiting for an
opponent → another player sits in the other seat → "Join" → play. Resign, offer rematch, leave.
Full rules: chess (castling, en passant, promotion, check, mate, stalemate); checkers (8×8, forced
capture, multi-jump, kings). Pixel-styled board UI in the panel (DOM or canvas), click-to-move with
legal-move highlights. Test page: two instances in one page wired to each other, playing a game.

## MAIN agent → js/main.js, index.html, css/style.css
Loop, buffer + integer upscale, camera (integer px), zoom, input, A* pathfinding over
`SC.world.walkable`, entities (me, demo bots, remote peers, ghosts, barista NPC), sit/bed
transitions (walk to approach tile → slide onto seat / into bed), networking, chat, character creator
built from `SC.chars.OPTIONS`, people list, modes, focus rank, barista ordering, games panel host.
Networking: artifact `room` capability, presence only (see v1 reference in test/v1-reference.html):
`const room = await window.claude.use('room')` (may be null/absent → solo mode with demo bots).
Presence object `{cafe: {...me}, g: games.myPresence()}`; throttle to ~10/s; ≤ 4 KB total.
When a peer leaves while awake, keep a local ghost that walks to a free bed and sleeps (as v1).
Modes: Focus (do-not-disturb: others' chat bubbles and log muted for you, can't be invited to games,
others see a focus badge; focus time accrues while seated in Focus mode) / Chill (chat, games).
Focus rank: total focus minutes in localStorage, coffee-themed ranks, shown in people list and to
others via presence. Barista: click barista or the till → walk to orderSpot → order menu → barista
walks to machine, brews (progress), returns, "Order for NAME!" → you hold a cup (opts.holding='cup');
when you sit, the cup sits on your table (state.sitters item).

## Round 3 additions (v3)
- `js/arcade.js` → `SC.arcade` { GAMES, open(id, {onClose(score, best, id), onBest(best, id)}), close(), isOpen(), current() }.
  Original mini games on a 168x144 pixel screen: `maze` Bean Maze, `snake` Latte Line, `bricks` Saucer Smash.
  Own rAF loop while open; captures keys in the capture phase (Esc leaves); best scores in localStorage `studycafe.v3.arcade`.
- World interactables with `kind:'arcade'` carry `game`; `kind:'vending'` opens the snack machine. Other kinds toast a line.
- Focus grace: standing up or switching to Chill pauses the session for 180 s (`GRACE`); sitting at any study seat in
  Focus mode resumes it; after that it resets. Pomodoro breaks run whether you sit or not.
- Beans: +1 per focus minute, start with 10 (`studycafe.v3.beans`), spent at the snack machine. `me.snack = {item, until}`;
  standing characters hold it (`drawCharacter` opts `holding:'snack', snackC`), seated at a table it sits on the table
  (`state.sitters.get(id).snack`).
- Presence `cafe` gains: `sn` snack id, `ac` arcade game id, `pk` ECDH P-256 public key (base64 raw),
  `pm` [[toPeer, id, ivB64, ctB64]] private messages (AES-GCM, AAD = `id|toPeer`, at most 6 pending),
  `pa` [[fromPeer, lastId]] acks. Senders drop acked messages. Nothing persists.
- `SC.world.bg` is the background colour around the map.

## Round 4 additions (v4)
- New scripts, loaded in this order: core, chars, world, **pets**, games, arcade, **ambience**, main.
- `SC.world`: rain is always on at night (`setRain(on)`, `raining()`), wet ground with puddles and lamp/window
  reflections, drips on the outer windows; `openAir(x, y)` → 0 under a roof … 1 outside (used to mix the rain sound).
  Whiteboard room (zone `board`) with interactables `kind:'whiteboard'`; the board face is drawn from
  `state.board` (a 41x25 canvas, transparent where nothing is drawn). 7 arcade cabinets.
- `js/ambience.js` → `SC.ambience` { start(), setOn(bool), isOn(), setVolume(0..1), setOutdoor(0..1), state() }.
  Web Audio rain only (pink-noise hiss, brown-noise body, two drop loops, window taps indoors). No music.
  Must be started from a user gesture; the on/off choice is saved in `studycafe.v2.pref` as `rain`.
- `js/pets.js` → `SC.pets` { update(dt, busySeatIds), drawables(list), hit(wx, wy), pet(id), near(x, y, r), cats() }.
  Four cats on a wall-clock schedule (`Date.now()`), so every client agrees where they are; they nap on free
  sofa / armchair / beanbag seats and move over if a person takes the seat.
- `SC.chars`: holding values `sip` and `bite`; shop options in `OPTIONS` carry `shop: true` and per-value price `p`
  (hat: none, sprout, bow, catears, beret, flowers, party, chef, halo, crown; tag: plain, mint, rose, sky, lilac, gold —
  `nodraw` keys are not part of the sprite cache key). Hats come off in bed and replace a beanie or cap.
  `tagLift(look)` → px to raise a name tag above a tall hat. Character raster buffer is taller (oy 64 standing, 70 seated).
- main: owned shop items in `studycafe.v4.owned` (['hat:party', …]); saving the creator swaps anything not bought back
  to the last owned choice. Weekly board `studycafe.v4.week` {wk, s}; streak `studycafe.v4.streak` {n, last, day, ds}
  (10 focus minutes in a day counts). Items you hold last until you finish them with Eat / Drink (portions).
- Presence `cafe` gains: `sp` 1|2 while sipping/biting, `gf` [[to, giftId, item, left]] gifts (≤ 4, acked, back to the
  giver after 90 s), `ga` [[from, giftId]] acks, `rx` [reactionId, ts], `wk` weekly minutes + `wid` week id (Monday,
  local date) + `sk` streak days, look keys `hat` and `tag`, and `wb` = [epoch, killBelow, lowestListed,
  [[id, colour*2 + size-1, deciseconds, points]]] whiteboard strokes on an 80x50 grid (2 base64url chars per point,
  ≤ 1400 chars; older strokes stay with whoever has them, ids ≥ lowestListed that vanish were undone, ids < killBelow
  were cleared, a higher epoch means the board was wiped).
