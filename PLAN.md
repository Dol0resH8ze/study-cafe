# Study Cafe, round 5: shared plan for the agent team

The cafe is an isometric pixel-art study cafe for laroi's class. It is a static site (no build step) deployed on
Vercel from this repo's `main` branch, with multiplayer on Supabase Realtime. Several agents build round 5 at the
same time, each on its own git branch in its own worktree, and the lead merges the branches at the end. This file is
the contract between you.

## What laroi asked for (their words, lightly tidied)
1. Voice chat.
2. Saved progress: beans, rank, streaks, hats and whiteboard drawings stored in Supabase so they follow you to any
   device. Sleeping students stay in bed after their tab closes. "I need you to implement some kind of id you can log in with."
3. Studying: a shared focus timer for a table (everyone starts and takes breaks together); a personal to-do list with a
   small cheer above your head when you tick something off; study goals like "2 hours today" that earn bonus beans.
4. Fun: emotes such as wave, dance and high-five that you do with someone nearby; more easter eggs, like a power cut
   where only candles light the cafe; seasonal decorations (snow outside the windows, a winter tree in the lobby) that
   you can switch on or off; new arcade games and a high score board for each machine.
5. Cozy: sound choices next to the rain, like a fireplace crackle or quiet cafe chatter (still no music); a dorm bed you
   can decorate with your own blanket colour and a poster; move the whiteboard to the library, in a corner.
6. Make the characters better.
7. Add a second story: an attic with a secret big table for studying.
8. Fix any bugs you run into.

## Rules that always apply
- Original art, names and games only. laroi's style reference is Project Zomboid: use the genre look (isometric pixel
  art), never copy assets, names, characters, levels or the look of a specific existing game. Arcade games must be
  original designs with original names (genre mechanics are fine, recreations are not).
- It is always night, with rain (or snow when winter decorations are on). No music, ever: ambience only.
- Everything still has to run with no Supabase at all (inside a Claude artifact, opened from disk, or offline): then
  the player is a guest, saving is local, voice chat is hidden, and nothing throws.
- Keep it usable on phones (the layout switches at 760 px wide; see `isMobile()` and the mobile CSS in style.css).
- Keep the pixel look: the world is drawn into a low-res buffer (`bctx`) and upscaled by an integer factor; crisp UI
  overlays (name tags, bubbles) are drawn on the full-res canvas (`ctx`). HUD panels are HTML using the CSS variables
  in `css/style.css` (`--panel`, `--ink`, `--tom`, `--sage`, `--px` for the pixel font, `--body` for body text).
- Write plain, friendly UI text for students. No em dashes in UI text.

## Code layout
- `index.html` loads, in order: core, chars, world, pets, games, arcade, ambience, **mods, store, cloud**, config,
  net-supabase, **account, voice, emotes, house, study, fun**, main. Each bold file is new this round.
- `js/main.js` owns the loop, rendering, input, pathfinding, entities, presence, chat, focus, HUD.
- `js/mods.js`: feature modules register with `SC.mods.add(name, hooks)`; main.js calls the hooks (list at the top
  of mods.js). Put your feature in **your own file** and use hooks instead of growing main.js. If you need a hook or
  an API entry that doesn't exist, add it to main.js in one or two lines, next to the existing ones, and say so in
  your report.
- `SC.main.api` (also passed to `init(api)`): live getters and helpers from main.js: `me, ents, clock, mode,
  focusSec, sessionSec, weekSec, beans, addBeans(n), spendBeans(n), room, myPeer, MW, MH, seats(), beds(),
  gameTables(), inters(), seatById(id), bedById(id), walk(i,j), findPath, routeTo(e,i,j,goal), goSeat, goBed,
  getUp, placeBed, placeSeat, freeBed, mkEnt, lookOf, toast(text, kind), say(e,text), addLog, pushPresence(force),
  react(id), people(), zoneAt(x,y), cv, ctx, bctx, x0, y0, dS, dpr, zoom, toScr(wx,wy), pxBox, bubble, isMobile(),
  PXF, BODYF, $`.
- `js/store.js` (`SC.store`): **all** per-player saved data goes through it (`get/set/getRaw/setRaw`), never
  straight to localStorage, so it can sync to the player's account. New keys: `studycafe.v5.<feature>`.
- `js/cloud.js` (`SC.cloud`): shared class data (arcade scores, sleepers, weekly board). Local fallback today; the
  accounts agent puts it on Supabase without changing the API.
- `js/net-supabase.js`: the room shim, plus `SC.net = { room, id, config, client() }` (shared Supabase client).
  `SC.net` is undefined when there is no Supabase.

## Who owns what
Only edit files you own. Small, clearly needed edits to main.js / index.html / style.css are allowed (see above).
If you find a bug in someone else's file, fix it only if it is tiny and blocks you; otherwise list it in your report.

| Agent | Owns | Builds |
|---|---|---|
| ACCOUNTS | js/account.js, js/store.js, js/cloud.js, css/account.css, supabase/schema.sql, net-supabase.js (client parts) | login ids, cloud save, sleepers who stay in bed, saved whiteboard, class-wide weekly board, score storage |
| VOICE | js/voice.js, css/voice.css | proximity voice chat |
| CHARS | js/chars.js, js/emotes.js, css/emotes.css | better characters, emotes incl. high-five |
| WORLD | js/world.js, js/house.js, css/house.css (+ pets.js if cats need moving) | whiteboard to the library corner, secret attic (2nd floor), winter decorations, bed decorating |
| STUDY | js/study.js, css/study.css | table focus timer, to-do list + cheer, study goals + bonus beans |
| FUN | js/arcade.js, js/ambience.js, js/fun.js, css/fun.css | new arcade games + high score boards, power cut easter egg, fireplace / chatter sounds |

## Shared contracts (so the pieces fit when merged)
**Presence.** Each player's presence (`presencePayload()` in main.js) must stay under ~3.9 KB, and it is sent up to 4
times a second, so add only tiny fields, only while they matter, and validate everything you read from peers (treat
it as hostile input). Reserved keys in the `cafe` object (add them in your `presence(c)` hook, read them in
`peer(e, d)`):
- ACCOUNTS: `u` (short public account id, signed-in players only)
- VOICE: `vc` (1 while in voice chat)
- CHARS: `em` ([emoteId, startTs, targetPeerId?])
- WORLD: `bd` ([bedId, blanketId, posterId] for your claimed bed), floor is derived from x/y (see attic)
- STUDY: `tt` (table timer: [tableId, startTs, focusMin, breakMin]), `td` (timestamp of your last ticked to-do), `gl` (goal reached today: minutes)
- FUN: `pc` (power cut started at ts), `pk` is taken (private chat key), so use `pf` for "power fixed at ts"
Existing keys you must not reuse: v n l x y s seat bed d mode rank fm m mt hold o sn ac wk wid sk pw bg sp rx gf ga wb zm zk pk pm pa.

**Entities.** `e.uid` (account id, ACCOUNTS), `e.sleeper` (true for a saved sleeper whose tab is closed, ACCOUNTS;
create them with `api.mkEnt('sleeper-<uid>', 'ghost', name, look, x, y)` and `api.placeBed`), `e.bedDecor`
(`{ bed, blanket, poster }`, WORLD reads it for every entity to paint beds), `e.emote` (CHARS), `e.voice` (VOICE).

**My bed.** `SC.store` key `studycafe.v5.bed` = `{ bed: '<bedId>', blanket: '<id>', poster: '<id>' }`. WORLD owns
claiming and decorating (and returns it from the `pickBed` hook so logging off walks you to your own bed).
ACCOUNTS includes it with saved sleepers so a closed tab still shows the decorated bed.

**Floors (attic).** WORLD adds `SC.world.floorAt(x, y)` (0 = ground, 1 = attic) and makes main.js draw, hit-test and
show name tags only for things on the viewer's floor, and path across floors through the stairs. If you draw
anything at a world position, skip it when `SC.world.floorAt && SC.world.floorAt(x, y) !== viewerFloor`
(`api.viewFloor()` will exist after WORLD's merge; guard with `typeof`).

**Season.** WORLD adds `SC.world.season` ('none' | 'winter') and `SC.world.setSeason(s)`, saved in SC.store
`studycafe.v5.season`, and fires `document.dispatchEvent(new CustomEvent('cafe:season', { detail: { season } }))`.
FUN swaps the rain sound for a soft winter wind while it is 'winter'.

**Power cut.** FUN exposes `SC.fun.powerOut` (bool). Others may read it (e.g. arcade screens go dark).

**Scores.** FUN calls `SC.cloud.submitScore(machineId, gameId, score, name)` and `SC.cloud.topScores(machineId, gameId)`.

**Beans.** Use `api.addBeans(n)` / `api.spendBeans(n)` (they save and update the HUD).

**HUD placement** (build your UI from JS in your module so index.html doesn't conflict):
- floating toolbar `#zoom` (bottom right: zoom, reactions, sound): CHARS adds an emote button, WORLD a winter
  toggle, FUN turns `#snd` into a sound mixer opener.
- top bar `#top`: VOICE adds a mic button before `#dmBtn`; ACCOUNTS adds the signed-in name / sign out where it fits.
- side panel `#side` tabs (People, Chat, Rank): STUDY adds a "Study" tab (to-dos, goal, table timer).
- the person card `#pcard` actions: CHARS adds "High-five", VOICE may add a per-person mute.

## Testing
- `test/tools/drive.sh <scenario> [out.png]` runs `test/main-real.html#<scenario>` in headless Chrome (regenerated
  from index.html each run, without Supabase, with a mock room for `#room`). requestAnimationFrame does not run
  headless, so drivers step the game through `SC.main._test` (`T.skip(sec)`, `T.step()`, `T.enter()`, `T.peer(id,
  presence)` to fake a classmate, `T.render()` before a screenshot).
- Put your scenarios in **your own** `test/drive-<agent>.js` (see `test/drive-mods.js`): it runs after main-drive.js
  when the URL hash is one of your scenario names, and logs `DRIVE ...` lines. Look at the screenshot for anything
  visual.
- `test/tools/regress.sh` runs the 34 existing scenarios; it must stay all OK on your branch.
- `test/tools/cdp-run.mjs <url> <jsExpr> [ms] [w] [h] [shot.png]` runs a page in real time (rAF works) and polls an
  expression; use it for timing-sensitive or audio/WebRTC checks.
- `test/tools/shot.sh <url> <out.png> <w> <h>` for test pages such as `test/world.html`, `test/arcade.html`,
  `test/hats.html`.
- Headless Chrome here has no Pixelify Sans font, so small pixel-font digits look odd in screenshots; real users get the font.
- The container can't reach supabase.co. Test Supabase code against local stand-ins (a mock, or local Postgres).

## Git
- Work only in your worktree (given in your task). Commit to your branch as you go with clear messages; the lead
  merges. Never push, never merge or rebase other branches, never touch `main`.
- End commit messages with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01K2sqT82vp54cDbPPomuRys`
