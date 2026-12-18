# Accounts on Supabase: setup

Players sign in with a username and password (no email). Their beans, rank, streak, hats, character and other
progress are saved in your Supabase project, so they follow them to any device. Sleeping students, the class weekly
board, arcade high scores and whiteboard drawings are saved there too.

## Do this once

1. Open the SQL editor of your project:
   https://supabase.com/dashboard/project/aghpykksffsejyppwvwf/sql/new
2. Open `supabase/schema.sql` from this repo, copy the whole file and paste it into the editor.
3. Click **Run**. You should see "Success. No rows returned".

That's it. Reload the cafe and you will see the sign-in screen. If Supabase asks you to confirm because the
script changes permissions, confirm: the script locks the tables so the site can only use them through its own
checked functions.

Running the file again later (for example after an update) is safe: it keeps all accounts and progress.

## Good to know

- There is no email, so a forgotten password can't be reset by the player. You can set a new one in the SQL
  editor (change the name and the password):

  ```sql
  update cafe_users set pw_hash = extensions.crypt('new-password', extensions.gen_salt('bf', 8)), failed_logins = 0, locked_until = null
  where username_key = lower('their_username');
  ```

- Delete an account and everything it saved:

  ```sql
  delete from cafe_users where username_key = lower('their_username');
  ```

- After 10 wrong passwords in a row an account is locked for 5 minutes.
- Players who choose "Play as a guest" keep their progress on that device only, as before. If they make an
  account later on the same device, their progress moves into it.
- The tables are `cafe_users`, `cafe_sessions`, `cafe_players`, `cafe_scores`, `cafe_boards` and
  `cafe_strokes`. You can look at them in the Table Editor.

## For developers: testing without Supabase

`test/accounts/` has a local stand-in (Postgres + PostgREST + a small gateway, see `start.sh`):

- `test/accounts/start.sh` starts it and loads `schema.sql`.
- `node test/accounts/rpc-test.mjs` checks every database function through supabase-js
  (set `SUPABASE_JS` to a local copy of supabase-js).
- `node test/accounts/e2e.mjs [shotDir]` runs the real page against it in headless Chrome.
- `test/tools/regress.sh acct-guest acct-cloud acct-sleepers acct-u acct-board acct-wb` checks the guest side.
