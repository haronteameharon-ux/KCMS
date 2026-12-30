-- =====================================================================
-- KCMS 25: English Learning Club, and approving from a notification.
--   * Word of the day: only the admin writes sample sentences.
--   * Library and chain story: public only after the admin approves.
--   * Funny mistakes and guessing games: the admin has 5 minutes. After that
--     they are public by themselves; then the admin can take one away or ban.
--   * A notification about something to check has Approve and Don't approve
--     buttons, in the bell and in Telegram.
-- Run it once, after 24_club_admins.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- Changes one place in a function that exists, and stops if that place is not there.
create or replace function pg_temp.patch(fn text, was text, now_ text)
returns void language plpgsql as $$
declare def text;
begin
  select pg_get_functiondef(oid) into strict def from pg_proc where proname = fn and pronamespace = 'public'::regnamespace;
  if (length(def) - length(replace(def, was, ''))) <> length(was) then raise exception 'KCMS 25: % is not as expected', fn; end if;
  execute replace(def, was, now_);
end $$;

-- ---------------------------------------------------------------------
-- 1. Word of the day: sample sentences from the admin, one on each line
-- ---------------------------------------------------------------------
alter table public.words drop constraint words_example_check;
alter table public.words add constraint words_example_check check (char_length(example) <= 600);
select pg_temp.patch('prepare_club_post', $a$      if char_length(new.body) not between 5 and 300 then raise exception 'Write one sentence.'; end if;$a$,
  $b$      raise exception 'Only the club admin writes the sample sentences.';$b$);

-- ---------------------------------------------------------------------
-- 2. What waits, and until when. live_at = public by itself from then on.
-- ---------------------------------------------------------------------
alter table public.club_posts add column live_at timestamptz;
alter table public.guess_games add column status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  add column live_at timestamptz, add column admin_note text not null default '' check (char_length(admin_note) <= 200);
alter table public.chain_stories drop constraint chain_stories_status_check;
alter table public.chain_stories add constraint chain_stories_status_check check (status in ('pending', 'open', 'done', 'rejected'));
alter table public.chain_lines add column status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  add column admin_note text not null default '' check (char_length(admin_note) <= 200),
  add column placed_at timestamptz not null default now();       -- the order in the story is the order of approval
update public.chain_lines set placed_at = created_at;
create index club_posts_live_idx on public.club_posts (live_at) where live_at is not null;
create index guess_games_live_idx on public.guess_games (live_at) where live_at is not null;

-- A notification can carry the thing it is about: post:12, line:5, game:7, quote:3.
alter table public.notifications add column action text not null default '' check (action ~ '^([a-z]{2,10}:[0-9]{1,18})?$');
create or replace function public.notify_check(uids uuid[], p_title text, p_body text, p_link text, p_action text)
returns void
language sql security definer set search_path = public
as $$
  insert into public.notifications (user_id, kind, title, body, link, action)
  select distinct u, 'check', left(p_title, 150), left(coalesce(p_body, ''), 300), p_link, p_action
    from unnest(uids) u join public.profiles p on p.id = u and not p.is_disabled where u is distinct from auth.uid();
$$;
create or replace function public.log_act(cid bigint, p_what text, p_detail text)
returns void
language sql security definer set search_path = public
as $$
  insert into public.admin_log (club_id, admin_id, who, what, detail)
  select cid, p.id, coalesce(nullif(p.person, ''), p.username), p_what, left(coalesce(p_detail, ''), 120) from public.profiles p where p.id = auth.uid() and p.kind = 'club_admin' and p.club_id = cid;
$$;
revoke execute on function public.notify_check(uuid[], text, text, text, text), public.log_act(bigint, text, text) from public, anon, authenticated;

-- What nobody stopped in 5 minutes becomes public. pg_cron runs it every
-- minute, and the pages run it before they show a list.
create or replace function public.release_due()
returns int
language plpgsql security definer set search_path = public
as $$
declare n int; m int;
begin
  if auth.uid() is not null and public.my_kind() is null then return 0; end if;
  perform set_config('kcms.auto', '1', true);                       -- not something that an admin did
  with due as (update public.club_posts set status = 'approved', decided_at = now(), live_at = null where status = 'pending' and live_at <= now() returning author_id, kind, club_id, coalesce(nullif(title, ''), extra ->> 'said', body) as said)
  insert into public.notifications (user_id, kind, title, body, link)
  select d.author_id, 'post', 'Your funny ' || public.post_word(d.kind) || ' is public now', left(d.said, 200), public.club_link(d.club_id, public.post_feature(d.kind)) from due d;
  get diagnostics n = row_count;
  with due as (update public.guess_games set status = 'approved', live_at = null where status = 'pending' and live_at <= now() returning author_id, club_id, answer)
  insert into public.notifications (user_id, kind, title, body, link)
  select d.author_id, 'post', 'Your guessing game is on', left('The answer: ' || d.answer, 200), public.club_link(d.club_id, 'guessing') from due d;
  get diagnostics m = row_count;
  perform set_config('kcms.auto', '', true);
  return n + m;
end $$;
select pg_temp.patch('log_admin', $a$  if cid is null then return null; end if; $a$, $b$  if cid is null or current_setting('kcms.auto', true) = '1' then return null; end if; $b$);
create trigger zz_admin_log after update or delete on public.guess_games for each row execute function public.log_admin('a guessing game');
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.schedule('kcms-release', '* * * * *', 'select public.release_due()'); end if;
end $$;

-- ---------------------------------------------------------------------
-- 3. Funny mistakes
-- ---------------------------------------------------------------------
select pg_temp.patch('prepare_club_post', $a$  if new.status = 'approved' then new.decided_at := now(); end if;$a$,
  $b$  if new.status = 'approved' then new.decided_at := now(); end if;
  new.live_at := case when new.status = 'pending' and new.kind = 'mistake' then now() + interval '5 minutes' end;$b$);
select pg_temp.patch('post_decide', $a$decided_at = coalesce(p.decided_at, now())$a$, $b$decided_at = coalesce(p.decided_at, now()), live_at = null$b$);
select pg_temp.patch('report_content', $a$public.post_is_live(p.club_id, p.kind) and$a$, $b$(p.kind = 'mistake' or public.post_is_live(p.club_id, p.kind)) and$b$);

create or replace function public.notify_club_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare said text := coalesce(nullif(new.title, ''), new.extra ->> 'said', new.body); admins uuid[] := public.club_admin_ids(new.club_id, public.post_feature(new.kind));
begin
  if new.status = 'pending' then
    perform public.notify_check(admins, case when new.live_at is null then 'New ' || public.post_word(new.kind) || ' to check' else 'New funny ' || public.post_word(new.kind) || ': 5 minutes to check' end,
      case new.kind when 'mistake' then left('Said: ' || (new.extra ->> 'said') || ' Meant: ' || (new.extra ->> 'meant') || case when new.body <> '' then ' ' || new.body else '' end, 300)
        when 'library' then left(new.title || case when new.body <> '' then ': ' || new.body else '' end, 300) else left(said, 200) end,
      'club-admin.html#posts-admin', 'post:' || new.id);
  elsif not coalesce(public.can_run(new.club_id, public.post_feature(new.kind)), false) then
    perform public.notify_users(admins, 'post',
      'New ' || case new.kind when 'ethics' then 'ethical experience' else public.post_word(new.kind) end || ' posted', left(said, 140), 'club-admin.html#posts-admin');
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 4. Guessing games
-- ---------------------------------------------------------------------
select pg_temp.patch('guess_start', $a$    values (cid, auth.uid(), p_category, clean, btrim(p_answer), coalesce((select array_agg(btrim(a)) from unnest(p_accepted) a where btrim(a) <> ''), '{}')) returning id into gid;$a$,
  $b$    values (cid, auth.uid(), p_category, clean, btrim(p_answer), coalesce((select array_agg(btrim(a)) from unnest(p_accepted) a where btrim(a) <> ''), '{}')) returning id into gid;
  if not coalesce(public.can_run(cid, 'guessing'), false) then
    update public.guess_games set status = 'pending', live_at = now() + interval '5 minutes' where id = gid;
    perform public.notify_check(public.club_admin_ids(cid, 'guessing'), 'New guessing game: 5 minutes to check', left('Answer: ' || btrim(p_answer) || '. ' || array_to_string(clean, ' / '), 300), 'club-admin.html#guessing-admin', 'game:' || gid);
  end if;$b$);
select pg_temp.patch('guess_submit', $a$  if g.author_id = auth.uid() then raise$a$, $b$  if g.status <> 'approved' then raise exception 'This game has not started yet.'; end if;
  if g.author_id = auth.uid() then raise$b$);
select pg_temp.patch('report_content', $a$from public.guess_games g where g.id = p_item;$a$, $b$from public.guess_games g where g.id = p_item and g.status = 'approved';$b$);
select pg_temp.patch('challenge_time', $a$from public.guess_games where id = p_id;$a$, $b$from public.guess_games where id = p_id and status = 'approved';$b$);

drop function public.guess_feed(bigint);
create function public.guess_feed(cid bigint)
returns table (id bigint, category text, author text, mine boolean, clues text[], closes_at timestamptz, created_at timestamptz, answer text, my_tries text[], my_points int, right_count bigint, tries bigint, reports int, status text, admin_note text)
language sql stable security definer set search_path = public
as $$
  select g.id, g.category, coalesce(nullif(u.full_name, ''), u.username), g.author_id = auth.uid(),
         case when g.author_id = auth.uid() or adm.yes then g.clues else g.clues[1:public.guess_clues_open(g.id)] end, g.closes_at, g.created_at,
         case when g.closes_at <= now() or g.author_id = auth.uid() or adm.yes or m.pts > 0 then g.answer end,
         coalesce(m.bodies, '{}'), coalesce(m.pts, 0),
         (select count(*) from public.guess_tries t where t.game_id = g.id and t.points > 0), (select count(*) from public.guess_tries t where t.game_id = g.id),
         case when adm.yes then public.report_count('game', g.id) end, g.status, case when g.author_id = auth.uid() or adm.yes then g.admin_note else '' end
    from public.guess_games g join public.profiles u on u.id = g.author_id
    cross join lateral (select coalesce(public.can_run(g.club_id, 'guessing'), false) as yes) adm
    left join lateral (select array_agg(t.body order by t.id) as bodies, max(t.points) as pts from public.guess_tries t where t.game_id = g.id and t.user_id = auth.uid()) m on true
   where g.club_id = cid and public.my_kind() is not null
     and (g.author_id = auth.uid() or (adm.yes and g.status <> 'rejected') or (g.status = 'approved' and public.report_count('game', g.id) < 3))
   order by (g.status = 'pending') desc, (g.closes_at > now()) desc, g.created_at desc limit 40;
$$;
create or replace function public.guess_decide(gid bigint, p_ok boolean, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare g public.guess_games;
begin
  select * into g from public.guess_games where id = gid for update;
  if g.id is null or not coalesce(public.can_run(g.club_id, 'guessing'), false) then raise exception 'Not allowed'; end if;
  if g.status <> 'pending' then raise exception 'This game was already checked.'; end if;
  update public.guess_games set status = case when p_ok then 'approved' else 'rejected' end, live_at = null, admin_note = case when p_ok then '' else left(btrim(coalesce(p_note, '')), 200) end where id = gid;
  perform public.notify_users(array[g.author_id], 'post', case when p_ok then 'Your guessing game is on' else 'Your guessing game was not approved' end,
    case when p_ok then left('The answer: ' || g.answer, 200) else left(btrim(coalesce(p_note, '')), 200) end, public.club_link(g.club_id, 'guessing'));
end $$;

-- ---------------------------------------------------------------------
-- 5. Chain story: every sentence of a student waits for the admin. Several
--    can wait at the same time; the admin picks which one comes next.
-- ---------------------------------------------------------------------
create or replace function public.chain_close_if_full(sid bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.chain_stories; late record;
begin
  select * into s from public.chain_stories where id = sid;
  if s.status <> 'open' or (select count(*) from public.chain_lines where story_id = sid and status = 'approved') < s.max_lines then return; end if;
  update public.chain_stories set status = 'done', ended_at = now() where id = sid;
  perform public.notify_users((select array_agg(distinct author_id) from public.chain_lines where story_id = sid and status = 'approved'), 'story', 'Story finished: ' || left(s.title, 100), 'Read what you all wrote.', public.club_link(s.club_id, 'story'));
  update public.chain_lines set status = 'rejected', admin_note = 'The story was finished before your sentence.' where story_id = sid and status = 'pending';
end $$;
revoke execute on function public.chain_close_if_full(bigint) from public, anon, authenticated;

create or replace function public.chain_add(sid bigint, p_body text)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.chain_stories; last_author uuid; is_admin boolean; lid bigint;
begin
  select * into s from public.chain_stories where id = sid for update;   -- one line at a time
  is_admin := coalesce(public.can_run(s.club_id, 'story'), false);
  if s.id is null or not public.club_has(s.club_id, 'story') or not (is_admin or public.is_active_student()) then raise exception 'Not allowed'; end if;
  if s.status <> 'open' then raise exception 'This story is not open.'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 3 and 250 then raise exception 'Write one sentence (up to 250 letters).'; end if;
  select author_id into last_author from public.chain_lines where story_id = sid and status = 'approved' order by placed_at desc, id desc limit 1;
  if last_author = auth.uid() then raise exception 'You wrote the last line. Wait for someone else to add one.'; end if;
  if exists (select 1 from public.chain_lines where story_id = sid and author_id = auth.uid() and status = 'pending') then raise exception 'Your sentence is still waiting for the admin.'; end if;
  if not is_admin and (select count(*) from public.chain_lines where author_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then raise exception 'Daily limit: you can send 10 sentences a day.'; end if;
  insert into public.chain_lines (story_id, author_id, body, status) values (sid, auth.uid(), btrim(p_body), case when is_admin then 'approved' else 'pending' end) returning id into lid;
  if is_admin then perform public.chain_close_if_full(sid);
  else perform public.notify_check(public.club_admin_ids(s.club_id, 'story'), 'Chain story: new sentence to check', left(btrim(p_body) || ' (' || s.title || ')', 300), 'club-admin.html#story-admin', 'line:' || lid);
  end if;
end $$;

create or replace function public.chain_start(cid bigint, p_title text, p_first text, p_max int default 20)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare sid bigint; lid bigint; is_admin boolean := coalesce(public.can_run(cid, 'story'), false);
begin
  if not public.club_has(cid, 'story') or not (is_admin or public.is_active_student()) then raise exception 'Not allowed'; end if;
  if not is_admin then
    if (select count(*) from public.chain_stories where club_id = cid and status = 'open') >= 6 then raise exception 'There are already 6 open stories. Add a line to one of them first.'; end if;
    if exists (select 1 from public.chain_stories s where s.club_id = cid and s.status in ('open', 'pending')
        and (select l.author_id from public.chain_lines l where l.story_id = s.id order by l.id limit 1) = auth.uid()) then
      raise exception 'You already started a story that is still open.'; end if;
    if (select count(*) from public.chain_lines where author_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then raise exception 'Daily limit: you can send 10 sentences a day.'; end if;
  end if;
  if char_length(btrim(coalesce(p_first, ''))) not between 3 and 250 then raise exception 'Write the first sentence (up to 250 letters).'; end if;
  insert into public.chain_stories (club_id, title, max_lines, status) values (cid, btrim(p_title), coalesce(p_max, 20), case when is_admin then 'open' else 'pending' end) returning id into sid;
  insert into public.chain_lines (story_id, author_id, body, status) values (sid, auth.uid(), btrim(p_first), case when is_admin then 'approved' else 'pending' end) returning id into lid;
  if is_admin then perform public.notify_users(public.club_member_ids(cid), 'story', 'New chain story: ' || left(btrim(p_title), 80), left(btrim(p_first), 140), public.club_link(cid, 'story'));
  else perform public.notify_check(public.club_admin_ids(cid, 'story'), 'New chain story to check: ' || left(btrim(p_title), 80), left(btrim(p_first), 300), 'club-admin.html#story-admin', 'line:' || lid);
  end if;
  return sid;
end $$;

create or replace function public.chain_decide(p_line bigint, p_ok boolean, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare l public.chain_lines; s public.chain_stories; note text := left(btrim(coalesce(p_note, '')), 200); tab text; sid bigint;
begin
  select story_id into sid from public.chain_lines where id = p_line;
  select * into s from public.chain_stories where id = sid for update;
  select * into l from public.chain_lines where id = p_line for update;
  if s.id is null or not coalesce(public.can_run(s.club_id, 'story'), false) then raise exception 'Not allowed'; end if;
  if l.status <> 'pending' then raise exception 'This sentence was already checked.'; end if;
  tab := public.club_link(s.club_id, 'story');
  if p_ok and s.status not in ('open', 'pending') then raise exception 'This story is finished.'; end if;
  update public.chain_lines set status = case when p_ok then 'approved' else 'rejected' end, admin_note = case when p_ok then '' else note end, placed_at = clock_timestamp() where id = p_line;
  if s.status = 'pending' then                                       -- the first sentence stands for the whole story
    update public.chain_stories set status = case when p_ok then 'open' else 'rejected' end where id = s.id;
    if p_ok then perform public.notify_users(array_remove(public.club_member_ids(s.club_id), l.author_id), 'story', 'New chain story: ' || left(s.title, 80), left(l.body, 140), tab); end if;
    perform public.notify_users(array[l.author_id], 'story', case when p_ok then 'Your story was approved: ' else 'Your story was not approved: ' end || left(s.title, 80), case when p_ok then 'Others can add to it now.' else note end, tab);
    perform public.log_act(s.club_id, case when p_ok then 'Approved a chain story' else 'Did not approve a chain story' end, s.title);
  else
    perform public.notify_users(array[l.author_id], 'story', case when p_ok then 'Your sentence is in the story' else 'Your sentence was not approved' end, case when p_ok then left(l.body, 200) else note end, tab);
    perform public.log_act(s.club_id, case when p_ok then 'Approved a story sentence' else 'Did not approve a story sentence' end, l.body);
    if p_ok then perform public.chain_close_if_full(s.id); end if;
  end if;
end $$;

create or replace function public.chain_feed(cid bigint)
returns table (id bigint, title text, max_lines int, status text, created_at timestamptz, ended_at timestamptz, lines jsonb)
language sql stable security definer set search_path = public
as $$
  select s.id, s.title, s.max_lines, s.status, s.created_at, s.ended_at,
         (select jsonb_agg(jsonb_build_object('id', l.id, 'mine', l.author_id = auth.uid(), 'author', coalesce(nullif(u.full_name, ''), u.username), 'status', l.status, 'at', l.created_at,
                    'note', case when l.author_id = auth.uid() then l.admin_note else '' end,
                    'hidden', public.report_count('line', l.id) >= 3,
                    'reports', case when adm.yes then public.report_count('line', l.id) end,
                    'body', case when public.report_count('line', l.id) >= 3 and not adm.yes then '' else l.body end) order by (l.status = 'approved') desc, l.placed_at, l.id)
            from public.chain_lines l join public.profiles u on u.id = l.author_id where l.story_id = s.id
             and (l.status = 'approved' or l.author_id = auth.uid() or (adm.yes and l.status = 'pending')))
    from public.chain_stories s cross join lateral (select coalesce(public.can_run(s.club_id, 'story'), false) as yes) adm
   where s.club_id = cid and public.my_kind() is not null
     and (s.status in ('open', 'done') or (adm.yes and s.status = 'pending') or exists (select 1 from public.chain_lines m where m.story_id = s.id and m.author_id = auth.uid()))
   order by (s.status = 'pending') desc, (s.status = 'open') desc, coalesce(s.ended_at, s.created_at) desc limit 30;
$$;
-- The writer can take back what still waits, or remove what was not approved.
create or replace function public.chain_withdraw(p_line bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare l public.chain_lines;
begin
  select * into l from public.chain_lines where id = p_line and author_id = auth.uid() and status <> 'approved' for update;
  if l.id is null or public.my_kind() is null then raise exception 'It was already checked.'; end if;
  if exists (select 1 from public.chain_stories where id = l.story_id and status in ('pending', 'rejected')) then delete from public.chain_stories where id = l.story_id;
  else delete from public.chain_lines where id = p_line; end if;
end $$;
select pg_temp.patch('report_content', $a$where l.id = p_item;$a$, $b$where l.id = p_item and l.status = 'approved';$b$);

-- ---------------------------------------------------------------------
-- 6. Approve or not from the notification itself
-- ---------------------------------------------------------------------
create or replace function public.item_status(p_action text)
returns text
language sql stable security definer set search_path = public
as $$
  select case split_part(p_action, ':', 1)
    when 'post' then (select status from public.club_posts where id = split_part(p_action, ':', 2)::bigint)
    when 'game' then (select status from public.guess_games where id = split_part(p_action, ':', 2)::bigint)
    when 'line' then (select status from public.chain_lines where id = split_part(p_action, ':', 2)::bigint)
    when 'quote' then (select status from public.quote_suggestions where id = split_part(p_action, ':', 2)::bigint) end;
$$;
revoke execute on function public.item_status(text) from public, anon, authenticated;

-- Gives back what to show the admin. The functions it calls check the rights.
create or replace function public.item_decide(p_action text, p_ok boolean)
returns text
language plpgsql security definer set search_path = public
as $$
declare n bigint := split_part(p_action, ':', 2)::bigint; st text;
begin
  if public.my_kind() is distinct from 'club_admin' then raise exception 'Not allowed'; end if;
  perform public.release_due();
  st := public.item_status(p_action);
  if st is null then return 'It was deleted.'; end if;
  if st = 'approved' then return case when p_ok then 'Everyone can already see it.' else 'It is already public. Open KCMS to take it down or ban the writer.' end; end if;
  if st = 'rejected' then return 'It was already turned down.'; end if;
  case split_part(p_action, ':', 1)
    when 'post' then perform public.post_decide(n, case when p_ok then 'approved' else 'rejected' end);
    when 'game' then perform public.guess_decide(n, p_ok);
    when 'line' then perform public.chain_decide(n, p_ok);
    when 'quote' then perform public.quote_decide(n, p_ok);
    else raise exception 'Not allowed';
  end case;
  return case when p_ok then 'Approved.' else 'Not approved. The student was told.' end;
end $$;
-- Which of my notifications still wait for an answer.
create or replace function public.my_open_items()
returns table (notification_id bigint, action text)
language plpgsql volatile security definer set search_path = public
as $$
begin
  if public.my_kind() is distinct from 'club_admin' then return; end if;
  perform public.release_due();
  return query select n.id, n.action from public.notifications n where n.user_id = auth.uid() and n.action <> '' and public.item_status(n.action) = 'pending' order by n.id desc limit 40;
end $$;

-- A press on a button in Telegram. The chat must be connected with the admin
-- who got that notification; then it counts as that admin.
create or replace function public.telegram_decide(p_chat bigint, p_notification bigint, p_ok boolean)
returns text
language plpgsql security definer set search_path = public
as $$
declare n public.notifications;
begin
  select x.* into n from public.notifications x join public.telegram_links t on t.user_id = x.user_id and t.chat_id = p_chat where x.id = p_notification and x.action <> '';
  if n.id is null then return 'This message is too old. Open KCMS.'; end if;
  perform set_config('request.jwt.claim.sub', n.user_id::text, true);
  return public.item_decide(n.action, p_ok);
exception when raise_exception then return left(sqlerrm, 180);
end $$;
revoke execute on function public.telegram_decide(bigint, bigint, boolean) from public, anon, authenticated;
grant execute on function public.telegram_decide(bigint, bigint, boolean) to service_role;

drop function public.delivery_claim(int);
create function public.delivery_claim(p_max int default 100)
returns table (id bigint, channel text, target text, p256dh text, auth text, notification_id bigint, title text, body text, link text, label text, action text)
language plpgsql volatile security definer set search_path = public
as $$
begin
  update public.delivery_settings s set busy_until = now() + interval '45 seconds' where s.busy_until < now();
  if not found then return; end if;
  delete from public.delivery_queue q where q.created_at < now() - interval '1 day' or q.tries >= 5;
  return query
  with taken as (
    update public.delivery_queue q set tries = q.tries + 1, due_at = now() + interval '2 minutes'
     where q.id in (select d.id from public.delivery_queue d where d.due_at <= now() order by d.id limit greatest(1, least(p_max, 200)))
    returning q.id, q.channel, q.target, q.notification_id)
  select t.id, t.channel, t.target, s.p256dh, s.auth, n.id, n.title, n.body, n.link,
         case p.kind when 'student' then '' else coalesce(nullif(p.full_name, ''), p.username) end, case when n.action <> '' and public.item_status(n.action) = 'pending' then n.action else '' end
    from taken t join public.notifications n on n.id = t.notification_id join public.profiles p on p.id = n.user_id
    left join public.push_subscriptions s on t.channel = 'push' and s.endpoint = t.target and s.user_id = n.user_id
   order by t.id;
  if not found then update public.delivery_settings set busy_until = '-infinity'; end if;
end $$;
revoke execute on function public.delivery_claim(int) from public, anon, authenticated;
grant execute on function public.delivery_claim(int) to service_role;

-- Quotes of the Civics club get the buttons too.
select pg_temp.patch('quote_send', $a$  insert into public.quote_suggestions (club_id, author_id, body, source) values (cid, auth.uid(), b, s);
  perform public.notify_users(public.club_admin_ids(cid, 'rights'), 'quote', 'New quote to check', left(b || ' (' || s || ')', 200), 'club-admin.html#rights-admin');$a$,
  $b$  insert into public.quote_suggestions (club_id, author_id, body, source) values (cid, auth.uid(), b, s);
  perform public.notify_check(public.club_admin_ids(cid, 'rights'), 'New quote to check', left(b || ' (' || s || ')', 300), 'club-admin.html#rights-admin', 'quote:' || currval(pg_get_serial_sequence('public.quote_suggestions', 'id')));$b$);

-- ---------------------------------------------------------------------
-- 7. The counts and texts that follow from this
-- ---------------------------------------------------------------------
select pg_temp.patch('club_pulse', $a$    ) as t (pos, key, n) where t.n > 0))$a$,
  $b$      , (9, 'story',      (select count(*) from public.chain_lines l join public.chain_stories s on s.id = l.story_id where s.club_id = cid and l.status = 'pending' and public.can_run(cid, 'story')))
      , (10, 'games',     (select count(*) from public.guess_games where club_id = cid and status = 'pending' and coalesce(live_at, 'infinity') > now() and public.can_run(cid, 'guessing')))
    ) as t (pos, key, n) where t.n > 0))$b$);
select pg_temp.patch('club_pulse', $a$p.status = 'pending' and public.can_run(cid, public.post_feature(p.kind))$a$, $b$p.status = 'pending' and coalesce(p.live_at, 'infinity') > now() and public.can_run(cid, public.post_feature(p.kind))$b$);
select pg_temp.patch('school_pulse', $a$(select count(*) from public.quote_suggestions where status = 'pending')$a$,
  $b$(select count(*) from public.quote_suggestions where status = 'pending') + (select count(*) from public.chain_lines where status = 'pending') + (select count(*) from public.guess_games where status = 'pending')$b$);
select pg_temp.patch('my_progress', $a$where l.author_id = me.uid)$a$, $b$where l.author_id = me.uid and l.status = 'approved')$b$);
-- Reading the word is done on the phone itself.
select pg_temp.patch('my_today', $a$exists (select 1 from public.club_posts p, me where p.kind = 'sentence' and p.ref_id = w.id and p.author_id = me.uid and p.status <> 'rejected')$a$, $b$false$b$);

update public.faq_items set answer = 'In most clubs the admin checks each one before others see it. Your own list shows whether it is waiting, approved or not approved, and why. Ideas and experiences in the Civics & Ethics Club show at once. Funny mistakes and guessing games show after 5 minutes, unless the admin says no.'
 where question = 'I sent an idea, a photo or a story, but I can''t see it.' and answer like 'In most clubs%';
insert into public.faq_items (topic, question, answer, position) values
 ('admin', 'Can I approve something without opening the dashboard?', 'Yes. Press Approve or Don''t approve under the notification, in the bell or in Telegram. For funny mistakes and guessing games you have 5 minutes; after that everyone sees them, and you can still take one down or ban the writer.', 6);

revoke execute on all functions in schema public from public, anon;
