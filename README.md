# Study Cafe

An isometric pixel-art study cafe for a class: make a student, study in Focus mode, order coffee, play chess,
checkers and arcade games, draw on the shared whiteboard, and log off to sleep in the dorm.

It is a static site (no build step). Multiplayer runs on Supabase Realtime.

## Run it on Vercel
1. Make a free project at https://supabase.com. In Project Settings → API copy the **Project URL** and the **anon public** key.
2. Put them in `js/config.js` (`supabaseUrl`, `supabaseAnonKey`) and commit.
3. On https://vercel.com: Add New → Project → import this repository. Framework preset: **Other**. No build command, output directory `.`.
4. Share the Vercel link. Everyone on the same link is in the same cafe. Add `?room=anything` to make a separate cafe.

## Test locally
Serve the folder with any static server, e.g. `npx serve .`, and open it in two browser windows.

## Notes
- Nothing is stored on a server: focus time, beans, hats and streaks live in each browser's localStorage.
- `js/net-supabase.js` stands in for the Claude artifact `room` API, so the same code runs in both places.
- Module APIs are described in CONTRACT.md.
