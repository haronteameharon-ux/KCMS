-- =====================================================================
-- 14: Young Explorer Club (exploration challenges) and English Learning
--     Club (word of the day, chain stories, guessing game).
--     Discoveries, the library and funny mistakes use the boards in 11.
-- Run after 13_civics.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Exploration challenges: a clue, a photo as proof, points when the
--    admin approves. Everyone's finds are shown after it closes.
-- ---------------------------------------------------------------------
alter table public.explore_challenges enable row level security;
create policy "explore: everyone reads" on public.explore_challenges for select to authenticated using (public.my_kind() is not null);
create policy "explore: admin adds" on public.explore_challenges for insert to authenticated with check (public.can_run(club_id, 'explore') and closes_at > now());
create policy "explore: admin edits" on public.explore_challenges for update to authenticated using (public.can_run(club_id, 'explore')) with check (public.can_run(club_id, 'explore'));
create policy "explore: admin deletes" on public.explore_challenges for delete to authenticated using (public.can_run(club_id, 'explore'));
revoke update on public.explore_challenges from authenticated, anon;
grant update (title, clue, points, needs_photo, closes_at) on public.explore_challenges to authenticated;
create or replace function public.notify_explore()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'explore', 'New exploration: ' || left(new.title, 100), left(new.clue, 140), public.club_link(new.club_id, 'explore'));
  return new;
end $$;
create trigger explore_notify after insert on public.explore_challenges for each row execute function public.notify_explore();
-- Deleting a challenge or a word takes its answers with it.
create or replace function public.drop_answers()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.club_posts where kind = tg_argv[0] and ref_id = old.id;
  return old;
end $$;
create trigger explore_drop after delete on public.explore_challenges for each row execute function public.drop_answers('proof');

create or replace function public.explore_counts(cid bigint)
returns table (challenge_id bigint, found bigint)
language sql stable security definer set search_path = public
as $$
  select c.id, count(p.id) from public.explore_challenges c
    left join public.club_posts p on p.kind = 'proof' and p.ref_id = c.id and p.status = 'approved'
   where c.club_id = cid and public.my_kind() is not null group by c.id;
$$;
create or replace function public.explore_leaderboard(cid bigint)
returns table (full_name text, grade text, points bigint, solved bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(u.full_name, ''), u.username), u.grade, sum(c.points), count(*), u.id = auth.uid()
    from public.club_posts p join public.explore_challenges c on c.id = p.ref_id join public.profiles u on u.id = p.author_id
   where p.kind = 'proof' and p.club_id = cid and p.status = 'approved' and u.kind = 'student' and not u.is_disabled and public.my_kind() is not null
   group by u.id order by 3 desc, 4 desc, min(p.created_at) limit 10;
$$;

-- ---------------------------------------------------------------------
-- 2. Word of the day. Words can be added weeks ahead; students only see
--    a word from its day on.
-- ---------------------------------------------------------------------
alter table public.words enable row level security;
create policy "words: from their day on" on public.words for select to authenticated
  using ((show_on <= public.school_today() and public.my_kind() is not null) or public.can_run(club_id, 'words'));
create policy "words: admin adds" on public.words for insert to authenticated with check (public.can_run(club_id, 'words'));
create policy "words: admin edits" on public.words for update to authenticated using (public.can_run(club_id, 'words')) with check (public.can_run(club_id, 'words'));
create policy "words: admin deletes" on public.words for delete to authenticated using (public.can_run(club_id, 'words'));
revoke update on public.words from authenticated, anon;
grant update (word, say, part, meaning, example, tigrigna, show_on) on public.words to authenticated;
create trigger words_drop after delete on public.words for each row execute function public.drop_answers('sentence');

create or replace function public.seed_words(cid bigint)
returns void
language sql security definer set search_path = public
as $$
  insert into public.words (club_id, word, say, part, meaning, example, show_on)
  select cid, v.word, v.say, v.part, v.meaning, v.example, public.school_today() + v.n from (values
    (0,  'curious',     'KYOOR-ee-us',      'adjective', 'Wanting to know or learn about something.', 'She was curious about how the radio worked, so she opened it.'),
    (1,  'persevere',   'pur-suh-VEER',     'verb',      'To keep trying even when it is difficult.', 'He persevered with maths and passed the exam.'),
    (2,  'generous',    'JEN-er-us',        'adjective', 'Happy to give time, help or things to others.', 'It was generous of you to share your lunch.'),
    (3,  'opportunity', 'op-er-TOO-ni-tee', 'noun',      'A good chance to do something.', 'The debate is an opportunity to practise speaking.'),
    (4,  'reliable',    'ri-LY-uh-bul',     'adjective', 'Someone or something you can trust to do what is expected.', 'Ask Sara. She is reliable and always on time.'),
    (5,  'encourage',   'in-KUR-ij',        'verb',      'To give someone hope or confidence.', 'Our teacher encourages us to ask questions.'),
    (6,  'solution',    'suh-LOO-shun',     'noun',      'An answer to a problem.', 'We found a cheap solution to the broken tap.'),
    (7,  'confident',   'KON-fi-dent',      'adjective', 'Sure that you can do something well.', 'After practising, he felt confident on stage.'),
    (8,  'improve',     'im-PROOV',         'verb',      'To become better, or make something better.', 'Reading every day will improve your English.'),
    (9,  'evidence',    'EV-i-dens',        'noun',      'Facts that show something is true.', 'What evidence do you have for that idea?'),
    (10, 'grateful',    'GRAYT-ful',        'adjective', 'Feeling thankful.', 'I am grateful for your help.'),
    (11, 'cooperate',   'koh-OP-er-ayt',    'verb',      'To work together for the same goal.', 'If the two classes cooperate, we can finish today.'),
    (12, 'challenge',   'CHAL-inj',         'noun',      'Something difficult that tests what you can do.', 'Climbing the hill was a challenge.'),
    (13, 'honest',      'ON-ist',           'adjective', 'Telling the truth. The h is silent.', 'Be honest: did you like the story?')
  ) as v (n, word, say, part, meaning, example)
  where not exists (select 1 from public.words w where w.club_id = cid);
$$;
revoke execute on function public.seed_words(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Chain stories: one line each, never two lines in a row by the same
--    person, until the story reaches its last line.
-- ---------------------------------------------------------------------
create table public.chain_stories (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 3 and 80),
  max_lines   int not null default 20 check (max_lines between 5 and 60),
  status      text not null default 'open' check (status in ('open', 'done')),
  created_at  timestamptz not null default now(),
  ended_at    timestamptz
);
create index chain_stories_idx on public.chain_stories (club_id, status, created_at desc);
create table public.chain_lines (
  id          bigint generated always as identity primary key,
  story_id    bigint not null references public.chain_stories (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 3 and 250),
  created_at  timestamptz not null default now()
);
create index chain_lines_idx on public.chain_lines (story_id, id);
alter table public.chain_stories enable row level security;
alter table public.chain_lines enable row level security;
revoke all on public.chain_stories, public.chain_lines from authenticated, anon;

create or replace function public.chain_start(cid bigint, p_title text, p_first text, p_max int default 20)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare sid bigint; is_admin boolean := coalesce(public.can_run(cid, 'story'), false);
begin
  if not public.club_has(cid, 'story') or not (is_admin or public.is_active_student()) then raise exception 'Not allowed'; end if;
  if not is_admin then
    if (select count(*) from public.chain_stories where club_id = cid and status = 'open') >= 6 then raise exception 'There are already 6 open stories. Add a line to one of them first.'; end if;
    if exists (select 1 from public.chain_stories s where s.club_id = cid and s.status = 'open'
        and (select l.author_id from public.chain_lines l where l.story_id = s.id order by l.id limit 1) = auth.uid()) then
      raise exception 'You already started a story that is still open.'; end if;
  end if;
  if char_length(btrim(coalesce(p_first, ''))) not between 3 and 250 then raise exception 'Write the first sentence (up to 250 letters).'; end if;
  insert into public.chain_stories (club_id, title, max_lines) values (cid, btrim(p_title), coalesce(p_max, 20)) returning id into sid;
  insert into public.chain_lines (story_id, author_id, body) values (sid, auth.uid(), btrim(p_first));
  perform public.notify_users(public.club_member_ids(cid), 'story', 'New chain story: ' || left(btrim(p_title), 80), left(btrim(p_first), 140), public.club_link(cid, 'story'));
  return sid;
end $$;
create or replace function public.chain_add(sid bigint, p_body text)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.chain_stories; last_author uuid; n int;
begin
  select * into s from public.chain_stories where id = sid for update;   -- one line at a time
  if s.id is null or not public.club_has(s.club_id, 'story') or not (public.is_active_student() or public.can_run(s.club_id, 'story')) then raise exception 'Not allowed'; end if;
  if s.status <> 'open' then raise exception 'This story is finished.'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 3 and 250 then raise exception 'Write one sentence (up to 250 letters).'; end if;
  select author_id into last_author from public.chain_lines where story_id = sid order by id desc limit 1;
  if last_author = auth.uid() then raise exception 'You wrote the last line. Wait for someone else to add one.'; end if;
  insert into public.chain_lines (story_id, author_id, body) values (sid, auth.uid(), btrim(p_body));
  select count(*) into n from public.chain_lines where story_id = sid;
  if n >= s.max_lines then
    update public.chain_stories set status = 'done', ended_at = now() where id = sid;
    perform public.notify_users((select array_agg(distinct author_id) from public.chain_lines where story_id = sid), 'story', 'Story finished: ' || left(s.title, 100), 'Read what you all wrote.', public.club_link(s.club_id, 'story'));
  end if;
end $$;
create or replace function public.chain_feed(cid bigint)
returns table (id bigint, title text, max_lines int, status text, created_at timestamptz, ended_at timestamptz, lines jsonb)
language sql stable security definer set search_path = public
as $$
  select s.id, s.title, s.max_lines, s.status, s.created_at, s.ended_at,
         (select jsonb_agg(jsonb_build_object('id', l.id, 'mine', l.author_id = auth.uid(), 'author', coalesce(nullif(u.full_name, ''), u.username),
                    'hidden', public.report_count('line', l.id) >= 3,
                    'reports', case when adm.yes then public.report_count('line', l.id) end,
                    'body', case when public.report_count('line', l.id) >= 3 and not adm.yes then '' else l.body end) order by l.id)
            from public.chain_lines l join public.profiles u on u.id = l.author_id where l.story_id = s.id)
    from public.chain_stories s cross join lateral (select coalesce(public.can_run(s.club_id, 'story'), false) as yes) adm
   where s.club_id = cid and public.my_kind() is not null order by (s.status = 'open') desc, coalesce(s.ended_at, s.created_at) desc limit 30;
$$;
create or replace function public.chain_manage(sid bigint, p_action text, p_line bigint default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.chain_stories s where s.id = sid and public.can_run(s.club_id, 'story')) then raise exception 'Not allowed'; end if;
  if p_action = 'finish' then update public.chain_stories set status = 'done', ended_at = now() where id = sid and status = 'open';
  elsif p_action = 'delete' then delete from public.chain_stories where id = sid;
  elsif p_action = 'delete_line' then delete from public.chain_lines where id = p_line and story_id = sid;
  else raise exception 'Unknown action'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 4. Guessing game: describe a film, singer, book... in English; others
--    guess. Clue 2 opens after 6 hours or 5 wrong guesses, clue 3 after
--    12 hours or 10. Fewer clues, more points: 3, 2, 1.
-- ---------------------------------------------------------------------
create table public.guess_games (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  category    text not null check (category in ('film', 'music', 'book', 'sport', 'history', 'place', 'other')),
  clues       text[] not null check (cardinality(clues) = 3),
  answer      text not null check (char_length(btrim(answer)) between 2 and 80),
  accepted    text[] not null default '{}',
  created_at  timestamptz not null default now(),
  closes_at   timestamptz not null default now() + interval '3 days'
);
create index guess_games_idx on public.guess_games (club_id, closes_at desc);
create table public.guess_tries (
  id          bigint generated always as identity primary key,
  game_id     bigint not null references public.guess_games (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 80),
  points      int not null default 0,       -- 0 = wrong
  created_at  timestamptz not null default now()
);
create index guess_tries_idx on public.guess_tries (game_id, user_id);
alter table public.guess_games enable row level security;
alter table public.guess_tries enable row level security;
revoke all on public.guess_games, public.guess_tries from authenticated, anon;

-- Same answer: ignores capitals, spaces, punctuation and a leading "the".
create or replace function public.norm_guess(t text)
returns text language sql immutable set search_path = public
as $$ select regexp_replace(regexp_replace(lower(btrim(coalesce(t, ''))), '^(the|a|an)\s+', ''), '[[:space:][:punct:]’‘“”]+', '', 'g'); $$;

create or replace function public.guess_clues_open(gid bigint)
returns int
language sql stable security definer set search_path = public
as $$
  select case when g.closes_at <= now() then 3 else least(3, 1 + greatest(
      floor(extract(epoch from now() - g.created_at) / 21600)::int,
      (select count(*) / 5 from public.guess_tries t where t.game_id = gid and t.points = 0)::int)) end
    from public.guess_games g where g.id = gid;
$$;
create or replace function public.guess_start(cid bigint, p_category text, p_clues text[], p_answer text, p_accepted text[] default '{}')
returns bigint
language plpgsql security definer set search_path = public
as $$
declare gid bigint; clean text[]; ans text := public.norm_guess(p_answer);
begin
  if not public.club_has(cid, 'guessing') or not (public.is_active_student() or public.can_run(cid, 'guessing')) then raise exception 'Not allowed'; end if;
  select array_agg(btrim(c)) into clean from unnest(p_clues) c;
  if cardinality(clean) is distinct from 3 or exists (select 1 from unnest(clean) c where char_length(c) not between 10 and 200) then
    raise exception 'Write 3 clues, each 10 to 200 letters long.'; end if;
  if ans = '' then raise exception 'Write the answer.'; end if;
  if char_length(ans) > 2 and exists (select 1 from unnest(clean) c where position(ans in public.norm_guess(c)) > 0) then raise exception 'A clue gives the answer away.'; end if;
  if (select count(*) from public.guess_games where author_id = auth.uid() and created_at > now() - interval '1 day') >= 2 then raise exception 'Daily limit: 2 games a day.'; end if;
  insert into public.guess_games (club_id, author_id, category, clues, answer, accepted)
    values (cid, auth.uid(), p_category, clean, btrim(p_answer), coalesce((select array_agg(btrim(a)) from unnest(p_accepted) a where btrim(a) <> ''), '{}')) returning id into gid;
  return gid;
end $$;
create or replace function public.guess_submit(gid bigint, p_guess text)
returns int   -- points won; 0 = wrong
language plpgsql security definer set search_path = public
as $$
declare g public.guess_games; pts int := 0;
begin
  select * into g from public.guess_games where id = gid for update;
  if g.id is null or not public.is_active_student() or not public.club_has(g.club_id, 'guessing') then raise exception 'Not allowed'; end if;
  if g.author_id = auth.uid() then raise exception 'You know the answer to this one!'; end if;
  if g.closes_at <= now() then raise exception 'This game is over.'; end if;
  if char_length(btrim(coalesce(p_guess, ''))) not between 1 and 80 then raise exception 'Write your guess.'; end if;
  if exists (select 1 from public.guess_tries where game_id = gid and user_id = auth.uid() and points > 0) then raise exception 'You already got this one.'; end if;
  if (select count(*) from public.guess_tries where game_id = gid and user_id = auth.uid()) >= 5 then raise exception 'You used your 5 guesses.'; end if;
  if public.norm_guess(p_guess) in (select public.norm_guess(a) from unnest(g.accepted || g.answer) a) then pts := 4 - public.guess_clues_open(gid); end if;
  insert into public.guess_tries (game_id, user_id, body, points) values (gid, auth.uid(), btrim(p_guess), pts);
  return pts;
end $$;
create or replace function public.guess_feed(cid bigint)
returns table (id bigint, category text, author text, mine boolean, clues text[], closes_at timestamptz, created_at timestamptz, answer text,
               my_tries text[], my_points int, right_count bigint, tries bigint, reports int)
language sql stable security definer set search_path = public
as $$
  select g.id, g.category, coalesce(nullif(u.full_name, ''), u.username), g.author_id = auth.uid(),
         case when g.author_id = auth.uid() or adm.yes then g.clues else g.clues[1:public.guess_clues_open(g.id)] end, g.closes_at, g.created_at,
         case when g.closes_at <= now() or g.author_id = auth.uid() or adm.yes or m.pts > 0 then g.answer end,
         coalesce(m.bodies, '{}'), coalesce(m.pts, 0),
         (select count(*) from public.guess_tries t where t.game_id = g.id and t.points > 0), (select count(*) from public.guess_tries t where t.game_id = g.id),
         case when adm.yes then public.report_count('game', g.id) end
    from public.guess_games g join public.profiles u on u.id = g.author_id
    cross join lateral (select coalesce(public.can_run(g.club_id, 'guessing'), false) as yes) adm
    left join lateral (select array_agg(t.body order by t.id) as bodies, max(t.points) as pts from public.guess_tries t where t.game_id = g.id and t.user_id = auth.uid()) m on true
   where g.club_id = cid and public.my_kind() is not null and (adm.yes or g.author_id = auth.uid() or public.report_count('game', g.id) < 3)
   order by (g.closes_at > now()) desc, g.created_at desc limit 40;
$$;
create or replace function public.guess_delete(gid bigint)
returns void language sql security definer set search_path = public
as $$ delete from public.guess_games g where g.id = gid and public.my_kind() is not null and (g.author_id = auth.uid() or public.can_run(g.club_id, 'guessing')); $$;
create or replace function public.guess_leaderboard(cid bigint, since timestamptz default '-infinity')
returns table (full_name text, grade text, points bigint, solved bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(u.full_name, ''), u.username), u.grade, sum(t.points), count(*), u.id = auth.uid()
    from public.guess_tries t join public.guess_games g on g.id = t.game_id join public.profiles u on u.id = t.user_id
   where g.club_id = cid and t.points > 0 and t.created_at >= since and not u.is_disabled and public.my_kind() is not null
   group by u.id order by 3 desc, 4 desc, min(t.created_at) limit 10;
$$;

-- ---------------------------------------------------------------------
-- 5. Report a comment, a story line or a game. Three reports hide it
--    until the admin looks. The admin is told on the first report.
-- ---------------------------------------------------------------------
create or replace function public.report_content(p_kind text, p_item bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare cid bigint; feature text;
begin
  if not public.is_active_student() then raise exception 'Not allowed'; end if;
  if p_kind = 'comment' then
    select p.club_id, public.post_feature(p.kind) into cid, feature from public.club_post_comments c join public.club_posts p on p.id = c.post_id where c.id = p_item;
  elsif p_kind = 'line' then
    select s.club_id, 'story' into cid, feature from public.chain_lines l join public.chain_stories s on s.id = l.story_id where l.id = p_item;
  elsif p_kind = 'game' then
    select g.club_id, 'guessing' into cid, feature from public.guess_games g where g.id = p_item;
  end if;
  if cid is null then raise exception 'It was already removed.'; end if;
  insert into public.content_reports (kind, item_id, user_id) values (p_kind, p_item, auth.uid()) on conflict do nothing;
  if found and public.report_count(p_kind, p_item) = 1 then
    perform public.notify_users(public.club_admin_ids(cid, feature), 'report', 'A student reported something', 'Please look at it and delete it if it breaks the rules.',
      'club-admin.html#' || case feature when 'story' then 'story-admin' when 'guessing' then 'guessing-admin' else 'posts-admin' end);
  end if;
end $$;
-- The admin says it is fine: the reports are cleared.
create or replace function public.reports_clear(p_kind text, p_item bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.content_reports r where r.kind = p_kind and r.item_id = p_item and case p_kind
    when 'comment' then exists (select 1 from public.club_post_comments c join public.club_posts p on p.id = c.post_id where c.id = p_item and public.can_run(p.club_id, public.post_feature(p.kind)))
    when 'line' then exists (select 1 from public.chain_lines l join public.chain_stories s on s.id = l.story_id where l.id = p_item and public.can_run(s.club_id, 'story'))
    else exists (select 1 from public.guess_games g where g.id = p_item and public.can_run(g.club_id, 'guessing')) end;
$$;

update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['discoveries', 'explore', 'ideas']) as f) where slug = 'young-explorer';
update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['words', 'library', 'mistakes', 'story', 'guessing']) as f) where slug = 'english-learning';
select public.seed_words(id) from public.clubs where slug = 'english-learning';

revoke execute on all functions in schema public from public, anon;
