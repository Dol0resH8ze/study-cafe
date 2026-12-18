-- =====================================================================================================================
-- Study Cafe: player accounts, saved progress and shared class data.
--
-- Install: Supabase dashboard -> SQL Editor -> New query -> paste this whole file -> Run.
-- Running it again is safe: it only creates what is missing and replaces the functions.
--
-- How it works
--   Players sign in with a username and password that the cafe_ functions below check (no email, no Supabase Auth).
--   Passwords are stored as bcrypt hashes; a sign-in gives the browser a random session token and the database keeps
--   only its sha256. The cafe_ tables are locked (row level security on, no policies, no grants), so the site's
--   publishable key can do nothing except call the cafe_ functions, and each function checks and caps its input.
--   Every function answers with JSON: { "ok": true, ... } or { "ok": false, "error": "<code>" }.
-- =====================================================================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;      -- crypt / gen_salt / digest / gen_random_bytes

-- ---------------------------------------------------------------------------------------------------------- tables --
create table if not exists public.cafe_users (
  id            uuid primary key default gen_random_uuid(),
  pid           text not null unique,                    -- short public id other players see (presence "u")
  username      text not null,
  username_key  text not null unique,                    -- lower(username): usernames are case-insensitive
  pw_hash       text not null,                           -- bcrypt
  data          jsonb not null default '{}'::jsonb,      -- saved progress: { "studycafe.v2.char": "<json text>", ... }
  data_rev      bigint not null default 0,
  created_at    timestamptz not null default now(),
  saved_at      timestamptz,
  last_login    timestamptz,
  failed_logins int not null default 0,                  -- wrong passwords in a row
  locked_until  timestamptz                              -- 5 minute lock after 10 wrong passwords in a row
);

create table if not exists public.cafe_sessions (
  token_hash  bytea primary key,                         -- sha256 of the token the browser keeps
  user_id     uuid not null references public.cafe_users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists cafe_sessions_user_idx on public.cafe_sessions (user_id);

-- where each signed-in player was last seen: sleeping students and the weekly board
create table if not exists public.cafe_players (
  user_id    uuid primary key references public.cafe_users(id) on delete cascade,
  room       text not null default 'main',
  name       text not null default 'Student',            -- character name
  look       jsonb not null default '{}'::jsonb,
  asleep     boolean not null default false,
  bed        text,
  decor      jsonb,                                      -- { bed, blanket, poster }
  week_id    text,                                       -- Monday of the week, 'YYYY-MM-DD'
  week_min   int not null default 0,
  focus_min  int not null default 0,
  last_seen  timestamptz not null default now()
);
create index if not exists cafe_players_room_idx on public.cafe_players (room, last_seen desc);
create index if not exists cafe_players_week_idx on public.cafe_players (week_id, week_min desc);

-- arcade high scores: each player's best per machine + game
create table if not exists public.cafe_scores (
  machine  text not null,
  game     text not null,
  user_id  uuid not null references public.cafe_users(id) on delete cascade,
  name     text not null,
  score    int not null,
  at       timestamptz not null default now(),
  primary key (machine, game, user_id)
);
create index if not exists cafe_scores_top_idx on public.cafe_scores (machine, game, score desc, at);
create index if not exists cafe_scores_user_idx on public.cafe_scores (user_id);

-- saved whiteboard strokes; a board's epoch goes up each time someone wipes it
create table if not exists public.cafe_boards (
  board       text primary key,
  epoch       int not null default 0,
  updated_at  timestamptz not null default now()
);
create table if not exists public.cafe_strokes (
  id          bigint generated always as identity primary key,
  board       text not null,
  epoch       int not null,
  user_id     uuid not null references public.cafe_users(id) on delete cascade,
  name        text not null default 'Classmate',
  cs          smallint not null,                         -- colour * 2 + (size - 1)
  t           bigint not null,                           -- drawing time (sets the drawing order)
  enc         text not null,                             -- grid points, 2 url-safe base64 characters each
  created_at  timestamptz not null default now()
);
create index if not exists cafe_strokes_board_idx on public.cafe_strokes (board, epoch, id);
create index if not exists cafe_strokes_user_idx on public.cafe_strokes (user_id, created_at);

-- lock every table: only the functions below (which run as the table owner) can read or write them
alter table public.cafe_users    enable row level security;
alter table public.cafe_sessions enable row level security;
alter table public.cafe_players  enable row level security;
alter table public.cafe_scores   enable row level security;
alter table public.cafe_boards   enable row level security;
alter table public.cafe_strokes  enable row level security;
revoke all on table public.cafe_users, public.cafe_sessions, public.cafe_players, public.cafe_scores,
  public.cafe_boards, public.cafe_strokes from public, anon, authenticated;
revoke all on sequence public.cafe_strokes_id_seq from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------- helpers (not callable) --
-- plain text: no control characters, single spaces, at most p_max characters; null when empty
create or replace function public.cafe__clean(p text, p_max int) returns text
language sql immutable set search_path = public, extensions, pg_temp as $$
  select nullif(btrim(left(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '[[:cntrl:]\u2028\u2029]', ' ', 'g'), '\s+', ' ', 'g')), p_max)), '')
$$;

-- a JSON number as a whole number, or null
create or replace function public.cafe__int(p jsonb) returns bigint
language sql immutable set search_path = public, extensions, pg_temp as $$
  select case when jsonb_typeof(p) = 'number' and (p #>> '{}')::numeric between -9e15 and 9e15 then floor((p #>> '{}')::numeric)::bigint end
$$;

-- a save patch must be { "<key>": "<text>" or null }; returns an error code, or null when it is fine
create or replace function public.cafe__check_patch(p jsonb) returns text
language plpgsql immutable set search_path = public, extensions, pg_temp as $$
declare k text; v jsonb; n int := 0;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'bad_data'; end if;
  if octet_length(p::text) > 80000 then return 'too_big'; end if;
  for k, v in select key, value from jsonb_each(p) loop
    n := n + 1;
    if n > 300 then return 'too_many_keys'; end if;
    if k !~ '^[A-Za-z0-9_.:-]{1,80}$' then return 'bad_key'; end if;
    if jsonb_typeof(v) not in ('string', 'null') then return 'bad_value'; end if;
  end loop;
  return null;
end $$;

-- the signed-in player for a session token (null if unknown or expired); a used session is kept for 60 more days
create or replace function public.cafe__uid(p_token text) returns uuid
language plpgsql set search_path = public, extensions, pg_temp as $$
declare h bytea; v uuid; ex timestamptz;
begin
  if p_token is null or length(p_token) < 20 or length(p_token) > 100 then return null; end if;
  h := digest(p_token, 'sha256');
  select user_id, expires_at into v, ex from public.cafe_sessions where token_hash = h;
  if v is null or ex <= now() then return null; end if;
  if ex < now() + interval '59 days' then
    update public.cafe_sessions set expires_at = now() + interval '60 days' where token_hash = h;
  end if;
  return v;
end $$;

-- a new session for a player; returns the token (only its hash is stored)
create or replace function public.cafe__new_session(p_user uuid) returns text
language plpgsql set search_path = public, extensions, pg_temp as $$
declare tok text := encode(gen_random_bytes(24), 'hex');
begin
  insert into public.cafe_sessions (token_hash, user_id, expires_at) values (digest(tok, 'sha256'), p_user, now() + interval '60 days');
  delete from public.cafe_sessions where user_id = p_user and (expires_at < now() or token_hash in (
    select token_hash from public.cafe_sessions where user_id = p_user order by created_at desc offset 20));
  return tok;
end $$;

create or replace function public.cafe__me(p_user uuid) returns jsonb
language sql stable set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object('ok', true, 'user', jsonb_build_object('id', u.pid, 'name', u.username), 'data', u.data, 'rev', u.data_rev)
  from public.cafe_users u where u.id = p_user
$$;

-- ------------------------------------------------------------------------------------------------------ accounts --
-- create an account (p_data: guest progress to bring along, same shape as cafe_save) and sign in
create or replace function public.cafe_signup(p_username text, p_password text, p_data jsonb default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uname text := btrim(coalesce(p_username, '')); v uuid; err text; d jsonb := '{}'::jsonb; tries int := 0;
begin
  if uname !~ '^[A-Za-z0-9_.]{3,20}$' then return jsonb_build_object('ok', false, 'error', 'bad_username'); end if;
  if p_password is null or char_length(p_password) < 6 then return jsonb_build_object('ok', false, 'error', 'short_password'); end if;
  if octet_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'long_password'); end if;
  if p_data is not null then
    err := public.cafe__check_patch(p_data);
    if err is not null then return jsonb_build_object('ok', false, 'error', err); end if;
    d := jsonb_strip_nulls(p_data);
    if octet_length(d::text) > 65536 then return jsonb_build_object('ok', false, 'error', 'too_big'); end if;
  end if;
  if exists (select 1 from public.cafe_users where username_key = lower(uname)) then
    return jsonb_build_object('ok', false, 'error', 'taken');
  end if;
  if (select count(*) from public.cafe_users where created_at > now() - interval '1 minute') >= 30 then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;
  loop
    begin
      insert into public.cafe_users (pid, username, username_key, pw_hash, data, data_rev, saved_at, last_login)
      values (substr(encode(gen_random_bytes(8), 'hex'), 1, 10), uname, lower(uname), crypt(p_password, gen_salt('bf', 8)),
              d, case when d = '{}'::jsonb then 0 else 1 end, now(), now())
      returning id into v;
      exit;
    exception when unique_violation then
      if exists (select 1 from public.cafe_users where username_key = lower(uname)) then
        return jsonb_build_object('ok', false, 'error', 'taken');
      end if;
      tries := tries + 1;
      if tries > 5 then raise; end if;                -- public id collision: try another one
    end;
  end loop;
  return public.cafe__me(v) || jsonb_build_object('token', public.cafe__new_session(v));
end $$;

create or replace function public.cafe_login(p_username text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare u public.cafe_users%rowtype; fails int;
begin
  select * into u from public.cafe_users where username_key = lower(btrim(coalesce(p_username, ''))) for update;
  if not found or p_password is null then return jsonb_build_object('ok', false, 'error', 'bad_login'); end if;
  if u.locked_until is not null and u.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'locked', 'wait', ceil(extract(epoch from u.locked_until - now())));
  end if;
  if octet_length(p_password) > 72 or u.pw_hash <> crypt(p_password, u.pw_hash) then
    fails := u.failed_logins + 1;
    if fails >= 10 then
      update public.cafe_users set failed_logins = 0, locked_until = now() + interval '5 minutes' where id = u.id;
      return jsonb_build_object('ok', false, 'error', 'locked', 'wait', 300);
    end if;
    update public.cafe_users set failed_logins = fails where id = u.id;
    return jsonb_build_object('ok', false, 'error', 'bad_login');
  end if;
  update public.cafe_users set failed_logins = 0, locked_until = null, last_login = now() where id = u.id;
  return public.cafe__me(u.id) || jsonb_build_object('token', public.cafe__new_session(u.id));
end $$;

create or replace function public.cafe_logout(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if p_token is not null and length(p_token) between 20 and 100 then
    delete from public.cafe_sessions where token_hash = digest(p_token, 'sha256');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- the signed-in player and their saved progress
create or replace function public.cafe_me(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v uuid := public.cafe__uid(p_token);
begin
  if v is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  return public.cafe__me(v);
end $$;

-- save progress: p_data = { "<key>": "<text>" } changes keys, { "<key>": null } removes them (64 KB in all)
create or replace function public.cafe_save(p_token text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v uuid := public.cafe__uid(p_token); err text; nd jsonb; r bigint;
begin
  if v is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  err := public.cafe__check_patch(p_data);
  if err is not null then return jsonb_build_object('ok', false, 'error', err); end if;
  select jsonb_strip_nulls(data || p_data) into nd from public.cafe_users where id = v for update;
  if octet_length(nd::text) > 65536 then return jsonb_build_object('ok', false, 'error', 'too_big'); end if;
  if (select count(*) from jsonb_object_keys(nd)) > 300 then return jsonb_build_object('ok', false, 'error', 'too_many_keys'); end if;
  update public.cafe_users set data = nd, data_rev = data_rev + 1, saved_at = now() where id = v returning data_rev into r;
  return jsonb_build_object('ok', true, 'rev', r);
end $$;

-- "still here" every minute, and "asleep" when the tab closes:
-- p_info = { room, name, look, asleep, bed, decor, week, wm (week minutes), fm (focus minutes) }
create or replace function public.cafe_heartbeat(p_token text, p_info jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v uuid := public.cafe__uid(p_token); i jsonb := coalesce(p_info, '{}'::jsonb); wk text; wm int; wmax int;
  old public.cafe_players%rowtype;
begin
  if v is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  if jsonb_typeof(i) <> 'object' or octet_length(i::text) > 4096 then return jsonb_build_object('ok', false, 'error', 'bad_data'); end if;
  wk := substring(i ->> 'week' from '^\d{4}-\d{2}-\d{2}$');
  if wk is not null and (wk::date > current_date + 1 or wk::date < current_date - 8) then wk := null; end if;
  -- minutes this week can't grow faster than time passes: at most the time since Monday (14 h of slack for time
  -- zones), and at most the time since the last heartbeat on top of the last value
  wm := least(greatest(coalesce(public.cafe__int(i -> 'wm'), 0), 0), 10080);
  if wk is not null then
    wmax := greatest(0, floor(extract(epoch from now() - (wk::date - interval '14 hours')) / 60));
    select * into old from public.cafe_players where user_id = v;
    if found and old.week_id = wk then
      wmax := least(wmax, old.week_min + 2 + ceil(extract(epoch from now() - old.last_seen) / 60));
    end if;
    wm := least(wm, wmax);
  end if;
  insert into public.cafe_players as p (user_id, room, name, look, asleep, bed, decor, week_id, week_min, focus_min, last_seen)
  values (v,
    coalesce(substring(i ->> 'room' from '^[A-Za-z0-9_-]{1,40}$'), 'main'),
    coalesce(public.cafe__clean(i ->> 'name', 20), 'Student'),
    case when jsonb_typeof(i -> 'look') = 'object' and octet_length((i -> 'look')::text) <= 2048 then i -> 'look' else '{}'::jsonb end,
    coalesce(i -> 'asleep' = 'true'::jsonb, false),
    substring(i ->> 'bed' from '^[A-Za-z0-9_:.-]{1,40}$'),
    case when jsonb_typeof(i -> 'decor') = 'object' and octet_length((i -> 'decor')::text) <= 300 then i -> 'decor' end,
    wk,
    wm,
    least(greatest(coalesce(public.cafe__int(i -> 'fm'), 0), 0), 10000000),
    now())
  on conflict (user_id) do update set
    room = excluded.room, name = excluded.name, look = excluded.look, asleep = excluded.asleep, bed = excluded.bed,
    decor = excluded.decor, focus_min = excluded.focus_min, last_seen = now(),
    week_id = coalesce(excluded.week_id, p.week_id),
    week_min = case when excluded.week_id is null then p.week_min else excluded.week_min end;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------------------------------------- class data --
-- students asleep in this room (or gone quiet for 3 minutes), seen in the last 14 days, most recent first
create or replace function public.cafe_sleepers(p_room text) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(jsonb_agg(s.x order by s.seen desc), '[]'::jsonb) from (
    select jsonb_build_object('uid', u.pid, 'name', p.name, 'look', p.look, 'bed', p.bed, 'decor', p.decor,
             'since', floor(extract(epoch from p.last_seen) * 1000)::bigint) as x, p.last_seen as seen
    from public.cafe_players p join public.cafe_users u on u.id = p.user_id
    where p.room = coalesce(substring(p_room from '^[A-Za-z0-9_-]{1,40}$'), 'main')
      and (p.asleep or p.last_seen < now() - interval '3 minutes')
      and p.last_seen > now() - interval '14 days'
    order by p.last_seen desc
    limit 30) s
$$;

-- this week's top signed-in players (the week starts on Monday, p_week_id = 'YYYY-MM-DD' of that Monday)
create or replace function public.cafe_weekly(p_week_id text) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(jsonb_agg(s.x order by s.m desc, s.seen desc), '[]'::jsonb) from (
    select jsonb_build_object('uid', u.pid, 'name', p.name, 'minutes', p.week_min, 'fm', p.focus_min) as x,
           p.week_min as m, p.last_seen as seen
    from public.cafe_players p join public.cafe_users u on u.id = p.user_id
    where p.week_id = substring(p_week_id from '^\d{4}-\d{2}-\d{2}$') and p.week_min > 0
    order by p.week_min desc, p.last_seen desc
    limit 20) s
$$;

-- an arcade score; keeps the player's best for that machine + game. rank = place in the top 10 (0 = not in it)
create or replace function public.cafe_submit_score(p_token text, p_machine text, p_game text, p_score bigint, p_name text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v uuid := public.cafe__uid(p_token); m text := public.cafe__clean(p_machine, 40); g text := coalesce(public.cafe__clean(p_game, 24), '');
  nm text; better boolean; rk int := 0; top int;
begin
  if v is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  if m is null or p_score is null or p_score < 0 or p_score > 10000000 then return jsonb_build_object('ok', false, 'error', 'bad_score'); end if;
  nm := coalesce(public.cafe__clean(p_name, 20), (select name from public.cafe_players where user_id = v), 'Student');
  if not exists (select 1 from public.cafe_scores where machine = m and game = g and user_id = v)
     and (select count(*) from public.cafe_scores where user_id = v) >= 300 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  insert into public.cafe_scores as s (machine, game, user_id, name, score, at) values (m, g, v, nm, p_score::int, now())
  on conflict (machine, game, user_id) do update set score = excluded.score, name = excluded.name, at = now()
    where excluded.score > s.score
  returning true into better;
  if coalesce(better, false) then
    select 1 + count(*) into rk from public.cafe_scores
     where machine = m and game = g and user_id <> v and (score > p_score or (score = p_score and at <= now()));
    if rk > 10 then rk := 0; end if;
  end if;
  select max(score) into top from public.cafe_scores where machine = m and game = g;
  return jsonb_build_object('ok', true, 'rank', rk, 'best', coalesce(top, p_score), 'improved', coalesce(better, false));
end $$;

create or replace function public.cafe_top_scores(p_machine text, p_game text) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(jsonb_agg(t.x order by t.sc desc, t.at_ asc), '[]'::jsonb) from (
    select jsonb_build_object('uid', u.pid, 'name', s.name, 'score', s.score, 'at', floor(extract(epoch from s.at) * 1000)::bigint) as x,
           s.score as sc, s.at as at_
    from public.cafe_scores s join public.cafe_users u on u.id = s.user_id
    where s.machine = public.cafe__clean(p_machine, 40) and s.game = coalesce(public.cafe__clean(p_game, 24), '')
    order by s.score desc, s.at asc
    limit 10) t
$$;

-- ------------------------------------------------------------------------------------------------- whiteboard --
-- the board's saved strokes (from its current epoch, oldest first)
create or replace function public.cafe_strokes(p_board text) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with b as (select coalesce((select epoch from public.cafe_boards where board = p_board), 0) as epoch)
  select jsonb_build_object('epoch', b.epoch, 'strokes', coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'uid', u.pid, 'name', s.name, 'cs', s.cs, 't', s.t, 'enc', s.enc) order by s.id)
    from (select * from public.cafe_strokes where board = p_board and epoch = b.epoch order by id desc limit 1500) s
    join public.cafe_users u on u.id = s.user_id), '[]'::jsonb))
  from b
$$;

-- save one finished stroke; answers { ok, id } or { ok: false, error: 'stale', epoch } when the board was wiped since
create or replace function public.cafe_add_stroke(p_token text, p_board text, p_epoch int, p_cs int, p_t bigint, p_enc text, p_name text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v uuid := public.cafe__uid(p_token); cur int; nid bigint;
begin
  if v is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  if p_board is null or p_board !~ '^[A-Za-z0-9_:.-]{1,60}$' or p_epoch is null or p_epoch < 0 or p_epoch > 1000000
     or p_cs is null or p_cs < 0 or p_cs > 13 or p_t is null or abs(p_t) > 1000000000000
     or p_enc is null or length(p_enc) not between 2 and 400 or length(p_enc) % 2 <> 0 or p_enc !~ '^[A-Za-z0-9_-]+$' then
    return jsonb_build_object('ok', false, 'error', 'bad_stroke');
  end if;
  if (select count(*) from public.cafe_strokes where user_id = v and created_at > now() - interval '1 minute') >= 200 then
    return jsonb_build_object('ok', false, 'error', 'slow_down');
  end if;
  insert into public.cafe_boards (board, epoch) values (p_board, p_epoch) on conflict (board) do nothing;
  select epoch into cur from public.cafe_boards where board = p_board for update;
  if p_epoch < cur then return jsonb_build_object('ok', false, 'error', 'stale', 'epoch', cur); end if;
  if p_epoch > cur then                                 -- someone wiped the board and nobody told us yet
    update public.cafe_boards set epoch = p_epoch, updated_at = now() where board = p_board;
    delete from public.cafe_strokes where board = p_board and epoch < p_epoch;
  end if;
  insert into public.cafe_strokes (board, epoch, user_id, name, cs, t, enc)
  values (p_board, p_epoch, v, coalesce(public.cafe__clean(p_name, 20), 'Classmate'), p_cs, p_t, p_enc)
  returning id into nid;
  -- at most 300 strokes per player and 1500 per board: the oldest go first
  delete from public.cafe_strokes where id in (select id from public.cafe_strokes where board = p_board and user_id = v order by id desc offset 300);
  delete from public.cafe_strokes where id in (select id from public.cafe_strokes where board = p_board order by id desc offset 1500);
  delete from public.cafe_strokes where id in (select id from public.cafe_strokes where user_id = v order by created_at desc, id desc offset 3000);
  return jsonb_build_object('ok', true, 'id', nid, 'epoch', p_epoch);
end $$;

-- remove your own strokes (undo / clear mine); p_ids = null removes all of yours on that board
create or replace function public.cafe_del_strokes(p_token text, p_board text, p_ids bigint[] default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v uuid := public.cafe__uid(p_token); n int;
begin
  if v is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  if p_ids is null then
    delete from public.cafe_strokes where board = p_board and user_id = v;
  else
    if cardinality(p_ids) > 500 then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
    delete from public.cafe_strokes where board = p_board and user_id = v and id = any (p_ids);
  end if;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;

-- wipe the board: anyone in the cafe can wipe it, so this needs no sign-in. The epoch only ever goes up, one step per call.
create or replace function public.cafe_wipe_board(p_board text, p_epoch int) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare cur int; nxt int;
begin
  if p_board is null or p_board !~ '^[A-Za-z0-9_:.-]{1,60}$' or p_epoch is null or p_epoch < 1 or p_epoch > 1000000 then
    return jsonb_build_object('ok', false, 'error', 'bad_board');
  end if;
  select epoch into cur from public.cafe_boards where board = p_board for update;
  if not found then return jsonb_build_object('ok', true, 'epoch', 0); end if;   -- nothing saved on it yet
  if p_epoch <= cur then return jsonb_build_object('ok', true, 'epoch', cur); end if;
  nxt := cur + 1;
  update public.cafe_boards set epoch = nxt, updated_at = now() where board = p_board;
  delete from public.cafe_strokes where board = p_board and epoch < nxt;
  return jsonb_build_object('ok', true, 'epoch', nxt);
end $$;

-- ------------------------------------------------------------------------------------------------ permissions --
revoke all on function public.cafe__clean(text, int), public.cafe__int(jsonb), public.cafe__check_patch(jsonb),
  public.cafe__uid(text), public.cafe__new_session(uuid), public.cafe__me(uuid) from public, anon, authenticated;
grant execute on function
  public.cafe_signup(text, text, jsonb), public.cafe_login(text, text), public.cafe_logout(text), public.cafe_me(text),
  public.cafe_save(text, jsonb), public.cafe_heartbeat(text, jsonb), public.cafe_sleepers(text), public.cafe_weekly(text),
  public.cafe_submit_score(text, text, text, bigint, text), public.cafe_top_scores(text, text), public.cafe_strokes(text),
  public.cafe_add_stroke(text, text, int, int, bigint, text, text), public.cafe_del_strokes(text, text, bigint[]),
  public.cafe_wipe_board(text, int)
to anon, authenticated;

notify pgrst, 'reload schema';
