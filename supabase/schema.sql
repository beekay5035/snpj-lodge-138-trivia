-- SNPJ Lodge 138 trivia shared store.
-- Run this once in the Supabase SQL editor.
-- Then create host users in Authentication, turn off public sign-ups,
-- and insert each host user id into public.hosts.

create extension if not exists pgcrypto;

create table if not exists public.hosts (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists public.bench_players (
  id uuid primary key default gen_random_uuid(),
  first_name text not null check (char_length(first_name) between 1 and 40),
  last_initial text not null check (char_length(last_initial) = 1),
  availability text not null,
  strength text not null,
  seat text not null check (seat in ('open', 'ask')),
  note text not null default '' check (char_length(note) <= 140),
  contact text not null,
  owner_token_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.bench_requests (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.bench_players (id) on delete cascade,
  team_name text not null check (char_length(team_name) between 1 and 60),
  contact text not null,
  note text not null default '' check (char_length(note) <= 140),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  request_token_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.leaderboard (
  id integer primary key default 1 check (id = 1),
  board jsonb not null
);

insert into public.leaderboard (id, board)
values (
  1,
  '{
    "example": true,
    "nights": [
      {
        "id": "2027-01",
        "label": "January",
        "teams": [
          { "name": "Lane Closers", "score": 36, "note": "Won the wager" },
          { "name": "Latimer Regulars", "score": 33, "note": "Close behind" },
          { "name": "The Side Order", "score": 31, "note": "Strong night" },
          { "name": "No Name Yet", "score": 24, "note": "Filled in from the bench" },
          { "name": "Gutter Diplomats", "score": 22, "note": "Back next month" }
        ]
      },
      {
        "id": "2027-02",
        "label": "February",
        "teams": [
          { "name": "Latimer Regulars", "score": 38, "note": "Won the night" },
          { "name": "Lane Closers", "score": 30, "note": "Quiet wager" },
          { "name": "Vinyl Cousins", "score": 29, "note": "One-night team" },
          { "name": "The Side Order", "score": 27, "note": "Even across the rounds" },
          { "name": "Gutter Diplomats", "score": 21, "note": "Back next month" }
        ]
      },
      {
        "id": "2027-03",
        "label": "March",
        "teams": [
          { "name": "Gutter Diplomats", "score": 35, "note": "Won the night" },
          { "name": "Lane Closers", "score": 34, "note": "One point behind" },
          { "name": "Latimer Regulars", "score": 28, "note": "Solid night" },
          { "name": "Fourth and Long", "score": 26, "note": "Visiting team" },
          { "name": "The Side Order", "score": 21, "note": "Back next month" }
        ]
      }
    ]
  }'::jsonb
)
on conflict (id) do nothing;

create or replace function public.is_host()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.hosts where user_id = auth.uid()
  );
$$;

create or replace function public.token_hash(p_token text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select encode(digest(p_token, 'sha256'), 'hex');
$$;

create or replace view public.bench_public
with (security_invoker = false)
as
select
  id,
  first_name,
  last_initial,
  availability,
  strength,
  seat,
  note,
  created_at
from public.bench_players;

create or replace view public.bench_requests_public
with (security_invoker = false)
as
select
  id,
  player_id,
  team_name,
  note,
  status,
  created_at
from public.bench_requests;

alter table public.hosts enable row level security;
alter table public.bench_players enable row level security;
alter table public.bench_requests enable row level security;
alter table public.leaderboard enable row level security;

drop policy if exists hosts_self on public.hosts;
create policy hosts_self on public.hosts
  for select
  using (user_id = auth.uid());

drop policy if exists leaderboard_read on public.leaderboard;
create policy leaderboard_read on public.leaderboard
  for select
  using (true);

drop policy if exists leaderboard_host_write on public.leaderboard;
create policy leaderboard_host_write on public.leaderboard
  for all
  using (public.is_host())
  with check (public.is_host());

create or replace function public.signup_player(
  p_first_name text,
  p_last_initial text,
  p_availability text,
  p_strength text,
  p_seat text,
  p_note text,
  p_contact text,
  p_owner_token text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
begin
  if p_owner_token is null or char_length(p_owner_token) < 16 then
    raise exception 'missing owner token';
  end if;
  insert into public.bench_players (
    first_name, last_initial, availability, strength, seat, note, contact, owner_token_hash
  ) values (
    trim(p_first_name),
    upper(trim(p_last_initial)),
    p_availability,
    p_strength,
    p_seat,
    coalesce(trim(p_note), ''),
    trim(p_contact),
    public.token_hash(p_owner_token)
  )
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.remove_player(p_id uuid, p_owner_token text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_host() then
    delete from public.bench_players where id = p_id;
    return;
  end if;
  delete from public.bench_players
  where id = p_id
    and owner_token_hash = public.token_hash(coalesce(p_owner_token, ''));
  if not found then
    raise exception 'not allowed';
  end if;
end;
$$;

create or replace function public.add_request(
  p_player_id uuid,
  p_team_name text,
  p_contact text,
  p_note text,
  p_request_token text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
  player_seat text;
begin
  if p_request_token is null or char_length(p_request_token) < 16 then
    raise exception 'missing request token';
  end if;
  select seat into player_seat from public.bench_players where id = p_player_id;
  if player_seat is distinct from 'ask' then
    raise exception 'player is not waiting for a request';
  end if;
  insert into public.bench_requests (player_id, team_name, contact, note, request_token_hash)
  values (
    p_player_id,
    trim(p_team_name),
    trim(p_contact),
    coalesce(trim(p_note), ''),
    public.token_hash(p_request_token)
  )
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.set_request_status(
  p_id uuid,
  p_status text,
  p_owner_token text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('approved', 'declined') then
    raise exception 'bad status';
  end if;
  if public.is_host() then
    update public.bench_requests set status = p_status where id = p_id;
    return;
  end if;
  update public.bench_requests as request
  set status = p_status
  from public.bench_players as player
  where request.id = p_id
    and player.id = request.player_id
    and player.owner_token_hash = public.token_hash(coalesce(p_owner_token, ''));
  if not found then
    raise exception 'not allowed';
  end if;
end;
$$;

create or replace function public.player_contact(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  result text;
begin
  select contact into result
  from public.bench_players
  where id = p_id and seat = 'open';
  if result is null and public.is_host() then
    select contact into result from public.bench_players where id = p_id;
  end if;
  return result;
end;
$$;

create or replace function public.approved_player_contact(p_request_id uuid, p_request_token text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  result text;
begin
  select player.contact into result
  from public.bench_requests as request
  join public.bench_players as player on player.id = request.player_id
  where request.id = p_request_id
    and request.status = 'approved'
    and (
      public.is_host()
      or request.request_token_hash = public.token_hash(coalesce(p_request_token, ''))
    );
  return result;
end;
$$;

create or replace function public.approved_team_contact(p_request_id uuid, p_owner_token text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  result text;
begin
  select request.contact into result
  from public.bench_requests as request
  join public.bench_players as player on player.id = request.player_id
  where request.id = p_request_id
    and request.status = 'approved'
    and (
      public.is_host()
      or player.owner_token_hash = public.token_hash(coalesce(p_owner_token, ''))
    );
  return result;
end;
$$;

create or replace function public.host_bench_export()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_host() then
    raise exception 'not allowed';
  end if;
  return jsonb_build_object(
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id,
        'firstName', first_name,
        'lastInitial', last_initial,
        'contact', contact,
        'availability', availability,
        'strength', strength,
        'seat', seat,
        'note', note,
        'created', created_at
      ) order by created_at desc)
      from public.bench_players
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', request.id,
        'playerId', request.player_id,
        'playerName', player.first_name || ' ' || player.last_initial || '.',
        'teamName', request.team_name,
        'contact', request.contact,
        'note', request.note,
        'status', request.status,
        'created', request.created_at
      ) order by request.created_at desc)
      from public.bench_requests as request
      join public.bench_players as player on player.id = request.player_id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.host_clear_bench()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_host() then
    raise exception 'not allowed';
  end if;
  delete from public.bench_requests;
  delete from public.bench_players;
end;
$$;

grant usage on schema public to anon, authenticated;
grant select on public.bench_public to anon, authenticated;
grant select on public.bench_requests_public to anon, authenticated;
grant select on public.leaderboard to anon, authenticated;
grant insert, update, delete on public.leaderboard to authenticated;
grant select on public.hosts to authenticated;

grant execute on function public.is_host() to anon, authenticated;
grant execute on function public.signup_player(text, text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.remove_player(uuid, text) to anon, authenticated;
grant execute on function public.add_request(uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.set_request_status(uuid, text, text) to anon, authenticated;
grant execute on function public.player_contact(uuid) to anon, authenticated;
grant execute on function public.approved_player_contact(uuid, text) to anon, authenticated;
grant execute on function public.approved_team_contact(uuid, text) to anon, authenticated;
grant execute on function public.host_bench_export() to authenticated;
grant execute on function public.host_clear_bench() to authenticated;
