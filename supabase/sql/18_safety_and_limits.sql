-- =====================================================================
-- KCMS 18: hidden names for the admin, turning an account off, 10 sport
-- requests a day, how long challenges stay, answers in a notification.
-- Run it once, after 17_trace_report.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Who wrote a post. Students never see a hidden name; the admin who
--    checks that board can. (Health questions, Safety & support messages
--    and election votes stay without a name for everyone.)
-- ---------------------------------------------------------------------
-- Names hidden before this file were promised to stay hidden from the admin too.
alter table public.club_posts add column name_promised boolean not null default false;
update public.club_posts set name_promised = true where anonymous;
create or replace function public.post_author(pid bigint)
returns table (full_name text, username text, grade text, is_student boolean, is_off boolean)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(u.full_name, ''), u.username), u.username, u.grade, u.kind = 'student', u.is_disabled
    from public.club_posts p join public.profiles u on u.id = p.author_id
   where p.id = pid and not p.name_promised and public.can_run(p.club_id, public.post_feature(p.kind));
$$;

-- ---------------------------------------------------------------------
-- 2. A club admin can turn off the account of a student who broke the
--    rules in that club. The student has to come to the admin in person;
--    the same club (or the school admin) turns it back on.
-- ---------------------------------------------------------------------
create table public.student_bans (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  banned_by   uuid references public.profiles (id) on delete set null,
  reason      text not null default '' check (char_length(reason) <= 300),
  created_at  timestamptz not null default now()
);
create index student_bans_club_idx on public.student_bans (club_id, created_at desc);
alter table public.student_bans enable row level security;       -- only through the functions below
revoke all on public.student_bans from anon, authenticated;

-- p_kind says where the admin found the student: member (p_item = user id),
-- post, comment, line (chain story) or game (p_item = its number).
create or replace function public.student_ban(cid bigint, p_kind text, p_item text, p_reason text default '')
returns text   -- the student's name
language plpgsql security definer set search_path = public
as $$
declare uid uuid; s public.profiles;
begin
  if cid is distinct from public.my_club() then raise exception 'Not allowed'; end if;
  case p_kind
    when 'member' then select user_id into uid from public.memberships where club_id = cid and user_id = p_item::uuid;
    when 'post' then select author_id into uid from public.club_posts p where p.id = p_item::bigint and p.club_id = cid and not p.name_promised and public.can_run(cid, public.post_feature(p.kind));
    when 'comment' then select c.author_id into uid from public.club_post_comments c join public.club_posts p on p.id = c.post_id
      where c.id = p_item::bigint and p.club_id = cid and public.can_run(cid, public.post_feature(p.kind));
    when 'line' then select l.author_id into uid from public.chain_lines l join public.chain_stories t on t.id = l.story_id
      where l.id = p_item::bigint and t.club_id = cid and public.can_run(cid, 'story');
    when 'game' then select g.author_id into uid from public.guess_games g where g.id = p_item::bigint and g.club_id = cid and public.can_run(cid, 'guessing');
    else raise exception 'Not allowed';
  end case;
  select * into s from public.profiles where id = uid for update;
  if s.id is null then raise exception 'Not allowed'; end if;
  if s.kind <> 'student' then raise exception 'This was not written by a student.'; end if;
  if s.is_disabled then raise exception 'This account is already turned off.'; end if;
  insert into public.student_bans (user_id, club_id, banned_by, reason) values (uid, cid, auth.uid(), left(btrim(coalesce(p_reason, '')), 300));
  update public.profiles set is_disabled = true where id = uid;
  return coalesce(nullif(s.full_name, ''), s.username);
end $$;

create or replace function public.student_unban(uid uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.student_bans b where b.user_id = uid and (b.club_id = public.my_club() or public.is_school_admin())) then raise exception 'Not allowed'; end if;
  update public.profiles set is_disabled = false where id = uid;     -- the trigger below removes the ban
end $$;

-- Turned on again from anywhere (also by the school admin): the ban is over.
create or replace function public.end_ban()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.student_bans where user_id = new.id;
  return new;
end $$;
create trigger profiles_end_ban after update of is_disabled on public.profiles
  for each row when (old.is_disabled and not new.is_disabled) execute function public.end_ban();

-- The club's own list; the school admin sees which club did it, not why.
create or replace function public.bans_list()
returns table (user_id uuid, full_name text, username text, grade text, club text, reason text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select b.user_id, coalesce(nullif(u.full_name, ''), u.username), u.username, u.grade, c.name, case when b.club_id = public.my_club() then b.reason end, b.created_at
    from public.student_bans b join public.profiles u on u.id = b.user_id join public.clubs c on c.id = b.club_id
   where b.club_id = public.my_club() or public.is_school_admin()
   order by b.created_at desc;
$$;
-- What the student is told at the login: which club to go to.
create or replace function public.my_ban()
returns text
language sql stable security definer set search_path = public
as $$ select c.name from public.student_bans b join public.clubs c on c.id = b.club_id where b.user_id = auth.uid(); $$;

-- ---------------------------------------------------------------------
-- 3. Field and equipment requests: 10 a day for the whole school.
-- ---------------------------------------------------------------------
create or replace function public.sport_requests_left(cid bigint)
returns int
language sql stable security definer set search_path = public
as $$
  select greatest(0, 10 - (select count(*) from public.sport_requests r, public.app_settings s
                            where r.club_id = cid and (r.created_at at time zone s.timezone)::date = public.school_today()))::int
   where public.my_kind() is not null;
$$;
create or replace function public.prepare_sport_request()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare item jsonb;
begin
  new.author_id := auth.uid(); new.created_at := now(); new.status := 'pending'; new.admin_note := ''; new.decided_at := null;
  new.purpose := btrim(new.purpose);
  if new.starts_at < now() - interval '1 hour' then raise exception 'That time has already passed.'; end if;
  if new.starts_at > now() + interval '60 days' then raise exception 'Requests can be up to 60 days ahead.'; end if;
  if new.kind = 'field' then new.items := '[]'::jsonb;
  else
    if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) not between 1 and 20 then raise exception 'Choose what you need.'; end if;
    for item in select * from jsonb_array_elements(new.items) loop
      if not exists (select 1 from public.sport_equipment e where e.id = (item ->> 'id')::bigint and e.club_id = new.club_id)
         or coalesce((item ->> 'qty')::int, 0) not between 1 and 99 then
        raise exception 'Choose what you need.';
      end if;
    end loop;
  end if;
  -- One at a time, so two students can't both take the last place.
  perform pg_advisory_xact_lock(hashtext('sport_requests'), new.club_id::int);
  if public.sport_requests_left(new.club_id) <= 0 then raise exception 'Limit reached: 10 requests were already sent today. Try again tomorrow.'; end if;
  if (select count(*) from public.sport_requests where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Daily limit: you can send 5 requests a day.';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 4. The admin decides how long a challenge or a game stays: longer,
--    shorter, or closed now (a time that has passed).
-- ---------------------------------------------------------------------
create or replace function public.challenge_time(p_kind text, p_id bigint, p_closes timestamptz)
returns void
language plpgsql security definer set search_path = public
as $$
declare cid bigint; old_time timestamptz; answered boolean := false; t timestamptz := greatest(p_closes, now());
begin
  if p_kind = 'science' then select club_id, closes_at, exists (select 1 from public.challenge_tries where challenge_id = p_id) into cid, old_time, answered from public.challenges where id = p_id;
  elsif p_kind = 'game' then select club_id, closes_at, exists (select 1 from public.guess_tries where game_id = p_id) into cid, old_time, answered from public.guess_games where id = p_id;
  elsif p_kind = 'explore' then select club_id, closes_at into cid, old_time from public.explore_challenges where id = p_id;
  end if;
  if cid is null or not public.can_run(cid, case p_kind when 'science' then 'challenges' when 'game' then 'guessing' else 'explore' end) then raise exception 'Not allowed'; end if;
  if p_closes is null or p_closes > now() + interval '365 days' then raise exception 'Choose a time in the next 12 months.'; end if;
  if old_time <= now() and answered then raise exception 'This one is closed and students have the answer. Make a new one.'; end if;
  if p_kind = 'science' then update public.challenges set closes_at = t where id = p_id;
  elsif p_kind = 'game' then update public.guess_games set closes_at = t where id = p_id;
  else update public.explore_challenges set closes_at = t where id = p_id; end if;
end $$;

-- ---------------------------------------------------------------------
-- 5. When a challenge or a game closes, everyone who tried gets the answer.
-- ---------------------------------------------------------------------
alter table public.challenges add column answers_sent boolean not null default false;
alter table public.guess_games add column answers_sent boolean not null default false;
update public.challenges set answers_sent = true where closes_at <= now();
update public.guess_games set answers_sent = true where closes_at <= now();
create or replace function public.send_answers()
returns int
language plpgsql security definer set search_path = public
as $$
declare n int; m int;
begin
  if auth.uid() is not null and public.my_kind() is null then return 0; end if;
  with due as (
    update public.challenges set answers_sent = true where closes_at <= now() and not answers_sent returning id, club_id, title, options, points
  )
  insert into public.notifications (user_id, kind, title, body, link)
  select t.user_id, 'challenge', left('Answer: ' || d.title, 150),
         left(case when t.is_right then 'You got it right: ' || d.points || case when d.points = 1 then ' point. ' else ' points. ' end else 'Not this time. ' end
           || 'The answer is ' || case when cardinality(d.options) > 0 then d.options[k.correct + 1] else k.accepted[1] end || '. ' || k.solution, 300),
         public.club_link(d.club_id, 'challenges')
    from due d join public.challenge_keys k on k.challenge_id = d.id join public.challenge_tries t on t.challenge_id = d.id
    join public.profiles p on p.id = t.user_id and not p.is_disabled;
  get diagnostics n = row_count;
  with due as (
    update public.guess_games set answers_sent = true where closes_at <= now() and not answers_sent returning id, club_id, answer
  )
  insert into public.notifications (user_id, kind, title, body, link)
  select t.user_id, 'challenge', left('The answer was: ' || d.answer, 150), 'The guessing game you tried has ended.', public.club_link(d.club_id, 'guessing')
    from due d join (select game_id, user_id from public.guess_tries group by 1, 2 having max(points) = 0) t on t.game_id = d.id
    join public.profiles p on p.id = t.user_id and not p.is_disabled;
  get diagnostics m = row_count;
  return n + m;
end $$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kcms-answers', '*/15 * * * *', 'select public.send_answers()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 6. The Help page says it plainly.
-- ---------------------------------------------------------------------
update public.faq_items set answer = 'Posts and comments show your name, unless you tick Hide my name. Then students can''t see your name. The school can check who posted if a rule is broken. Questions to the health club and messages in Safety & support are always without a name.'
 where question = 'Who can see what I write?';
insert into public.faq_items (topic, question, answer, position)
select 'privacy', 'My account is turned off. What do I do?', 'The login page says which club turned it off. Go to that club''s admin in person: only they or the school admin can turn it back on.', 9
 where not exists (select 1 from public.faq_items where question like 'My account is turned off%');
