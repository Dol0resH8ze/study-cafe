# Study Cafe

An isometric pixel-art study cafe for a class: make a student, study in Focus mode, order coffee, play chess,
checkers and arcade games, draw on the shared whiteboard, and log off to sleep in the dorm.

It is a static site (no build step). Multiplayer runs on Supabase Realtime.

## Test locally
Serve the folder with any static server, e.g. `npx serve .`, and open it in two browser windows.

## Notes
- Nothing is stored on a server: focus time, beans, hats and streaks live in each browser's localStorage.
- `js/net-supabase.js` stands in for the Claude artifact `room` API, so the same code runs in both places.
- Module APIs are described in CONTRACT.md.
