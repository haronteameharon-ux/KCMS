-- =====================================================================
-- 11: Shared boards for the last four clubs.
-- Run after 10_heritage_colors.sql.
--
-- One set of tables runs every "students write, the admin checks, then
-- the school sees it" page:
--   kind        feature (tab)   used for
--   idea        ideas           ideas and suggestions, with votes and comments
--   discovery   discoveries     a photo and what was found (Young Explorer)
--   ethics      ethics          ethical experiences (Civics & Ethics)
--   mistake     mistakes        funny English mistakes
--   library     library         books, texts, quotes, own writing
--   sentence    words           a sentence with the word of the day
--   proof       explore         photo proof for an exploration challenge
--
-- Nothing a student posts is public until the club admin approves it.
-- "Hide my name" hides it from everyone, the admin included.
-- Also here: polls, comments with a report button, student photo uploads.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Helpers
-- ---------------------------------------------------------------------
create or replace function public.is_active_student()
returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(public.my_kind() = 'student', false); $$;

create or replace function public.post_feature(p_kind text)
returns text
language sql immutable set search_path = public
as $$
  select case p_kind when 'idea' then 'ideas' when 'discovery' then 'discoveries' when 'ethics' then 'ethics'
    when 'mistake' then 'mistakes' when 'library' then 'library' when 'sentence' then 'words' when 'proof' then 'explore' end;
$$;

-- "Today" in the school's time zone (words of the day, deadlines).
create or replace function public.school_today()
returns date
language sql stable security definer set search_path = public
as $$ select (now() at time zone s.timezone)::date from public.app_settings s; $$;

-- Two tables that posts can answer to (their rules are in file 14).
create table public.words (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  word        text not null check (char_length(btrim(word)) between 1 and 40),
  say         text not null default '' check (char_length(say) <= 60),
  part        text not null default '' check (char_length(part) <= 20),
  meaning     text not null check (char_length(btrim(meaning)) between 2 and 300),
  example     text not null default '' check (char_length(example) <= 300),
  tigrigna    text not null default '' check (char_length(tigrigna) <= 60),
  show_on     date not null,
  created_at  timestamptz not null default now(),
  unique (club_id, show_on)
);
create table public.explore_challenges (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 3 and 100),
  clue         text not null check (char_length(btrim(clue)) between 5 and 1000),
  points       int not null default 1 check (points between 1 and 10),
  needs_photo  boolean not null default true,
  closes_at    timestamptz not null,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. Posts
-- ---------------------------------------------------------------------
create table public.club_posts (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind              text not null check (kind in ('idea', 'discovery', 'ethics', 'mistake', 'library', 'sentence', 'proof')),
  ref_id            bigint,           -- sentence: the word; proof: the challenge
  title             text not null default '' check (char_length(title) <= 120),
  body              text not null default '' check (char_length(body) <= 4000),
  extra             jsonb not null default '{}'::jsonb check (jsonb_typeof(extra) = 'object' and length(extra::text) <= 1500),
  anonymous         boolean not null default false,
  photo_path        text check (char_length(photo_path) <= 300),
  photo_thumb_path  text check (char_length(photo_thumb_path) <= 300),
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  stage             text not null default '' check (stage in ('', 'planned', 'doing', 'done')),
  admin_note        text not null default '' check (char_length(admin_note) <= 300),   -- private, to the writer
  reply             text not null default '' check (char_length(reply) <= 1000),       -- public answer
  featured          boolean not null default false,
  created_at        timestamptz not null default now(),
  decided_at        timestamptz,
  check ((photo_path is null) = (photo_thumb_path is null))
);
create index club_posts_idx on public.club_posts (club_id, kind, status, created_at desc);
create index club_posts_author_idx on public.club_posts (author_id, created_at desc);
create index club_posts_ref_idx on public.club_posts (kind, ref_id);

create or replace function public.prepare_club_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare is_admin boolean; folder text;
begin
  new.author_id := auth.uid(); new.created_at := now(); new.decided_at := null;
  new.stage := ''; new.admin_note := ''; new.reply := ''; new.featured := false;
  new.title := btrim(new.title); new.body := btrim(new.body);
  is_admin := coalesce(public.can_run(new.club_id, public.post_feature(new.kind)), false);
  new.status := case when is_admin then 'approved' else 'pending' end;
  if is_admin then new.decided_at := now(); new.anonymous := false; end if;
  if new.kind not in ('idea', 'ethics', 'mistake') then new.anonymous := false; end if;

  -- Photos must sit in the writer's own folder (students) or the club's (admin).
  if new.photo_path is not null then
    folder := 'club/' || new.club_id || '/' || case when is_admin then '' else 'u-' || new.author_id || '/' end;
    if new.kind not in ('discovery', 'proof', 'library') or not starts_with(new.photo_path, folder) or not starts_with(new.photo_thumb_path, folder) then
      raise exception 'This photo can''t be used here.';
    end if;
  else new.bytes := 0; end if;

  case new.kind
    when 'idea' then
      if char_length(new.title) < 4 then raise exception 'Give your idea a short title.'; end if;
    when 'discovery' then
      if char_length(new.title) < 3 or char_length(new.body) < 10 then raise exception 'Add a title and say what you found.'; end if;
      if new.photo_path is null then raise exception 'Add a photo of what you found.'; end if;
    when 'ethics' then
      if char_length(new.title) < 3 or char_length(new.body) < 20 then raise exception 'Add a title and tell what happened.'; end if;
    when 'mistake' then
      if char_length(btrim(coalesce(new.extra ->> 'said', ''))) not between 2 and 300 or char_length(btrim(coalesce(new.extra ->> 'meant', ''))) not between 2 and 300 then
        raise exception 'Write what was said and what was meant.';
      end if;
    when 'library' then
      if coalesce(new.extra ->> 'type', '') not in ('book', 'text', 'quote', 'own') then raise exception 'Choose what you are sharing.'; end if;
      if char_length(new.title) < 2 or char_length(new.body) < 5 then raise exception 'Add a title and some text.'; end if;
    when 'sentence' then
      if char_length(new.body) not between 5 and 300 then raise exception 'Write one sentence.'; end if;
      if not exists (select 1 from public.words w where w.id = new.ref_id and w.club_id = new.club_id and w.show_on <= public.school_today()) then
        raise exception 'This word is not open.'; end if;
      if exists (select 1 from public.club_posts p where p.kind = 'sentence' and p.ref_id = new.ref_id and p.author_id = new.author_id and p.status <> 'rejected') then
        raise exception 'You already sent a sentence for this word.'; end if;
    when 'proof' then
      if not exists (select 1 from public.explore_challenges c where c.id = new.ref_id and c.club_id = new.club_id and c.closes_at > now()) then
        raise exception 'This challenge is closed.'; end if;
      if new.photo_path is null and exists (select 1 from public.explore_challenges c where c.id = new.ref_id and c.needs_photo) then
        raise exception 'Add a photo as proof.'; end if;
      if char_length(new.body) < 3 then raise exception 'Say where and how you found it.'; end if;
      if exists (select 1 from public.club_posts p where p.kind = 'proof' and p.ref_id = new.ref_id and p.author_id = new.author_id and p.status <> 'rejected') then
        raise exception 'You already sent an answer for this challenge.'; end if;
  end case;
  if new.kind not in ('sentence', 'proof') then new.ref_id := null; end if;

  if not is_admin and (select count(*) from public.club_posts where author_id = new.author_id and kind = new.kind and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Daily limit: you can send 5 a day.';
  end if;
  return new;
end $$;
create trigger club_posts_prepare before insert on public.club_posts
  for each row execute function public.prepare_club_post();

create or replace function public.post_word(p_kind text)
returns text language sql immutable set search_path = public
as $$
  select case p_kind when 'idea' then 'idea' when 'discovery' then 'discovery' when 'ethics' then 'story' when 'mistake' then 'mistake'
    when 'library' then 'library post' when 'sentence' then 'sentence' else 'challenge answer' end;
$$;

create or replace function public.notify_club_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.status = 'pending' then
    perform public.notify_users(public.club_admin_ids(new.club_id, public.post_feature(new.kind)), 'post',
      'New ' || public.post_word(new.kind) || ' to check', left(coalesce(nullif(new.title, ''), new.extra ->> 'said', new.body), 140),
      'club-admin.html#posts-admin');
  end if;
  return new;
end $$;
create trigger club_posts_notify after insert on public.club_posts for each row execute function public.notify_club_post();

-- The table itself can't be read: everything goes through the functions
-- below, so a hidden name can't leak.
alter table public.club_posts enable row level security;
revoke all on public.club_posts from authenticated, anon;
grant insert (club_id, kind, ref_id, title, body, extra, anonymous, photo_path, photo_thumb_path, photo_width, photo_height, bytes)
  on public.club_posts to authenticated;
create policy "posts: students and the admin send" on public.club_posts for insert to authenticated
  with check (author_id = auth.uid() and public.club_has(club_id, public.post_feature(kind))
    and (public.is_active_student() or public.can_run(club_id, public.post_feature(kind))));

create table public.club_post_hearts (
  post_id     bigint not null references public.club_posts (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);
create or replace function public.post_is_public(pid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.club_posts p where p.id = pid and p.status = 'approved' and public.club_has(p.club_id, public.post_feature(p.kind))
    and (p.kind <> 'proof' or exists (select 1 from public.explore_challenges c where c.id = p.ref_id and c.closes_at <= now())));
$$;
alter table public.club_post_hearts enable row level security;
create policy "post hearts: see own" on public.club_post_hearts for select to authenticated using (user_id = auth.uid());
create policy "post hearts: add" on public.club_post_hearts for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_student() and public.post_is_public(post_id));
create policy "post hearts: take back" on public.club_post_hearts for delete to authenticated using (user_id = auth.uid());
revoke update on public.club_post_hearts from authenticated, anon;

-- ---------------------------------------------------------------------
-- 3. Comments (ideas and discoveries). Names are shown.
--    Three reports hide a comment until the admin looks at it.
-- ---------------------------------------------------------------------
create table public.club_post_comments (
  id          bigint generated always as identity primary key,
  post_id     bigint not null references public.club_posts (id) on delete cascade,
  author_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  created_at  timestamptz not null default now()
);
create index club_post_comments_idx on public.club_post_comments (post_id, created_at);
create or replace function public.prepare_comment()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.author_id := auth.uid(); new.created_at := now(); new.body := btrim(new.body);
  if (select count(*) from public.club_post_comments where author_id = new.author_id and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Daily limit: you can write 30 comments a day.';
  end if;
  return new;
end $$;
create trigger comments_prepare before insert on public.club_post_comments for each row execute function public.prepare_comment();
create or replace function public.notify_comment()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare p public.club_posts;
begin
  select * into p from public.club_posts where id = new.post_id;
  -- One notification per post until it is read, so a busy idea doesn't flood the phone.
  if not exists (select 1 from public.notifications n where n.user_id = p.author_id and n.kind = 'comment' and n.read_at is null
                  and n.title = left('New comment on "' || p.title, 140) || '"') then
    perform public.notify_users(array[p.author_id], 'comment', left('New comment on "' || p.title, 140) || '"', left(new.body, 140),
      public.club_link(p.club_id, public.post_feature(p.kind)));
  end if;
  return new;
end $$;
create trigger comments_notify after insert on public.club_post_comments for each row execute function public.notify_comment();
alter table public.club_post_comments enable row level security;
revoke all on public.club_post_comments from authenticated, anon;
grant insert (post_id, body) on public.club_post_comments to authenticated;
create or replace function public.can_comment(pid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.post_is_public(pid) and exists (select 1 from public.club_posts p where p.id = pid and p.kind in ('idea', 'discovery')
    and (public.is_active_student() or public.can_run(p.club_id, public.post_feature(p.kind))));
$$;
create policy "comments: write" on public.club_post_comments for insert to authenticated
  with check (author_id = auth.uid() and public.can_comment(post_id));

-- Reports for anything that is public without a check first:
-- comments, chain-story lines and guessing-game clues.
create table public.content_reports (
  kind        text not null check (kind in ('comment', 'line', 'game')),
  item_id     bigint not null,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (kind, item_id, user_id)
);
alter table public.content_reports enable row level security;
revoke all on public.content_reports from authenticated, anon;
create or replace function public.report_count(p_kind text, p_item bigint)
returns int
language sql stable security definer set search_path = public
as $$ select count(*)::int from public.content_reports r where r.kind = p_kind and r.item_id = p_item; $$;
revoke execute on function public.report_count(text, bigint) from public, anon, authenticated;

create or replace function public.post_comments(pid bigint)
returns table (id bigint, body text, author text, grade text, created_at timestamptz, mine boolean, reports int, hidden boolean)
language sql stable security definer set search_path = public
as $$
  select c.id, c.body, coalesce(nullif(u.full_name, ''), u.username), u.grade, c.created_at, c.author_id = auth.uid(),
         case when adm.yes then public.report_count('comment', c.id) end, public.report_count('comment', c.id) >= 3
    from public.club_post_comments c
    join public.club_posts p on p.id = c.post_id
    join public.profiles u on u.id = c.author_id
    cross join lateral (select coalesce(public.can_run(p.club_id, public.post_feature(p.kind)), false) as yes) adm
   where c.post_id = pid and public.my_kind() is not null and (public.post_is_public(pid) or adm.yes)
     and (adm.yes or c.author_id = auth.uid() or public.report_count('comment', c.id) < 3)
   order by c.created_at;
$$;
create or replace function public.comment_delete(comment_id bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.club_post_comments c using public.club_posts p
   where c.id = comment_id and p.id = c.post_id and (c.author_id = auth.uid() or public.can_run(p.club_id, public.post_feature(p.kind)));
$$;

-- ---------------------------------------------------------------------
-- 4. Reading and checking posts
-- ---------------------------------------------------------------------
create or replace function public.posts_feed(cid bigint, p_kind text, p_ref bigint default null)
returns table (id bigint, kind text, ref_id bigint, title text, body text, extra jsonb, anonymous boolean, author text, grade text,
               photo_path text, photo_thumb_path text, photo_width int, photo_height int, stage text, reply text, featured boolean,
               created_at timestamptz, hearts bigint, hearted boolean, comments bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select p.id, p.kind, p.ref_id, p.title, p.body, p.extra, p.anonymous,
         case when p.anonymous then null else coalesce(nullif(u.full_name, ''), u.username) end,
         case when p.anonymous then null else u.grade end,
         p.photo_path, p.photo_thumb_path, p.photo_width, p.photo_height, p.stage, p.reply, p.featured, p.created_at,
         (select count(*) from public.club_post_hearts h where h.post_id = p.id),
         exists (select 1 from public.club_post_hearts h where h.post_id = p.id and h.user_id = auth.uid()),
         (select count(*) from public.club_post_comments c where c.post_id = p.id and public.report_count('comment', c.id) < 3),
         p.author_id = auth.uid()
    from public.club_posts p join public.profiles u on u.id = p.author_id
   where p.club_id = cid and p.kind = p_kind and (p_ref is null or p.ref_id = p_ref)
     and public.my_kind() is not null and public.post_is_public(p.id)
   order by p.featured desc, p.created_at desc limit 200;
$$;

create or replace function public.my_posts(cid bigint, p_kind text)
returns table (id bigint, ref_id bigint, title text, body text, extra jsonb, anonymous boolean, status text, admin_note text,
               photo_path text, photo_thumb_path text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.id, p.ref_id, p.title, p.body, p.extra, p.anonymous, p.status, p.admin_note, p.photo_path, p.photo_thumb_path, p.created_at
    from public.club_posts p where p.club_id = cid and p.kind = p_kind and p.author_id = auth.uid() and public.my_kind() is not null
   order by p.created_at desc limit 50;
$$;

create or replace function public.posts_admin(cid bigint)
returns table (id bigint, kind text, ref_id bigint, title text, body text, extra jsonb, anonymous boolean, author text, grade text,
               photo_path text, photo_thumb_path text, status text, stage text, reply text, admin_note text, featured boolean,
               created_at timestamptz, hearts bigint, comments bigint, reported bigint, about text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.kind, p.ref_id, p.title, p.body, p.extra, p.anonymous,
         case when p.anonymous then null else coalesce(nullif(u.full_name, ''), u.username) end,
         case when p.anonymous then null else u.grade end,
         p.photo_path, p.photo_thumb_path, p.status, p.stage, p.reply, p.admin_note, p.featured, p.created_at,
         (select count(*) from public.club_post_hearts h where h.post_id = p.id),
         (select count(*) from public.club_post_comments c where c.post_id = p.id),
         (select count(*) from public.club_post_comments c where c.post_id = p.id and public.report_count('comment', c.id) > 0),
         case p.kind when 'proof' then (select e.title from public.explore_challenges e where e.id = p.ref_id)
                     when 'sentence' then (select w.word from public.words w where w.id = p.ref_id) end
    from public.club_posts p join public.profiles u on u.id = p.author_id
   where p.club_id = cid and public.can_run(cid, public.post_feature(p.kind))
   order by (p.status = 'pending') desc, p.created_at desc limit 400;
$$;

-- Approve, turn down, answer, or move an idea along.
create or replace function public.post_decide(pid bigint, p_status text, p_note text default '', p_stage text default '', p_reply text default '', p_featured boolean default false)
returns void
language plpgsql security definer set search_path = public
as $$
declare p public.club_posts; tab text;
begin
  select * into p from public.club_posts where id = pid for update;
  if p.id is null or not public.can_run(p.club_id, public.post_feature(p.kind)) then raise exception 'Not allowed'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'Choose approve or turn down.'; end if;
  update public.club_posts set status = p_status, admin_note = btrim(coalesce(p_note, '')),
    stage = case when p.kind = 'idea' then coalesce(p_stage, '') else '' end,
    reply = btrim(coalesce(p_reply, '')), featured = coalesce(p_featured, false) and p_status = 'approved', decided_at = coalesce(p.decided_at, now())
   where id = pid;
  tab := public.club_link(p.club_id, public.post_feature(p.kind));
  if p_status = 'approved' and p.status <> 'approved' then
    perform public.notify_users(array[p.author_id], 'post', 'Your ' || public.post_word(p.kind) || ' was approved', left(p.title, 140), tab);
  elsif p_status = 'rejected' and p.status <> 'rejected' then
    perform public.notify_users(array[p.author_id], 'post', 'Your ' || public.post_word(p.kind) || ' was not approved', left(coalesce(p_note, ''), 200), tab);
  elsif p_status = 'approved' and (coalesce(p_stage, '') is distinct from p.stage or btrim(coalesce(p_reply, '')) is distinct from p.reply) then
    perform public.notify_users(array[p.author_id] || coalesce((select array_agg(h.user_id) from public.club_post_hearts h where h.post_id = pid), '{}'),
      'post', left(case coalesce(p_stage, '') when 'planned' then 'Planned: ' when 'doing' then 'Being done now: ' when 'done' then 'Done: ' else 'The club answered: ' end || p.title, 140),
      left(coalesce(p_reply, ''), 200), tab);
  end if;
end $$;

-- Delete a post (its writer or the admin). Returns the photo files to remove.
create or replace function public.post_delete(pid bigint)
returns text[]
language plpgsql security definer set search_path = public
as $$
declare p public.club_posts;
begin
  select * into p from public.club_posts where id = pid;
  if p.id is null then return '{}'; end if;
  if public.my_kind() is null or (p.author_id <> auth.uid() and not public.can_run(p.club_id, public.post_feature(p.kind))) then raise exception 'Not allowed'; end if;
  delete from public.club_posts where id = pid;
  return array_remove(array[p.photo_path, p.photo_thumb_path], null);
end $$;

-- ---------------------------------------------------------------------
-- 5. Polls (part of Ideas). Results show after you vote, or when it closes.
-- ---------------------------------------------------------------------
create table public.club_polls (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  question    text not null check (char_length(btrim(question)) between 5 and 200),
  options     text[] not null check (cardinality(options) between 2 and 8 and array_position(options, null) is null and length(array_to_string(options, '')) <= 800),
  closes_at   timestamptz not null,
  created_at  timestamptz not null default now()
);
create index club_polls_idx on public.club_polls (club_id, closes_at desc);
create table public.club_poll_votes (
  poll_id     bigint not null references public.club_polls (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  choice      int not null check (choice >= 0),
  primary key (poll_id, user_id)
);
alter table public.club_polls enable row level security;
alter table public.club_poll_votes enable row level security;
create policy "polls: everyone reads" on public.club_polls for select to authenticated using (public.my_kind() is not null);
create policy "polls: admin adds" on public.club_polls for insert to authenticated with check (public.can_run(club_id, 'ideas') and closes_at > now());
create policy "polls: admin deletes" on public.club_polls for delete to authenticated using (public.can_run(club_id, 'ideas'));
revoke update on public.club_polls from authenticated, anon;
revoke all on public.club_poll_votes from authenticated, anon;

create or replace function public.poll_vote(pid bigint, p_choice int)
returns void
language plpgsql security definer set search_path = public
as $$
declare p public.club_polls;
begin
  select * into p from public.club_polls where id = pid;
  if p.id is null or not public.is_active_student() or not public.club_has(p.club_id, 'ideas') then raise exception 'Not allowed'; end if;
  if p.closes_at <= now() then raise exception 'This poll is closed.'; end if;
  if p_choice is null or p_choice < 0 or p_choice >= cardinality(p.options) then raise exception 'Choose one of the answers.'; end if;
  insert into public.club_poll_votes (poll_id, user_id, choice) values (pid, auth.uid(), p_choice)
    on conflict (poll_id, user_id) do update set choice = excluded.choice;
end $$;
create or replace function public.polls_feed(cid bigint)
returns table (id bigint, question text, options text[], closes_at timestamptz, created_at timestamptz, my_choice int, total bigint, counts bigint[])
language sql stable security definer set search_path = public
as $$
  select p.id, p.question, p.options, p.closes_at, p.created_at, v.choice,
         (select count(*) from public.club_poll_votes x where x.poll_id = p.id),
         case when v.choice is not null or p.closes_at <= now() or public.can_run(p.club_id, 'ideas') then
           (select array_agg((select count(*) from public.club_poll_votes x where x.poll_id = p.id and x.choice = i) order by i)
              from generate_series(0, cardinality(p.options) - 1) i) end
    from public.club_polls p left join public.club_poll_votes v on v.poll_id = p.id and v.user_id = auth.uid()
   where p.club_id = cid and public.my_kind() is not null
   order by (p.closes_at > now()) desc, p.closes_at desc limit 40;
$$;
create or replace function public.notify_poll()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'poll', 'New poll: ' || left(new.question, 120), '', public.club_link(new.club_id, 'ideas'));
  return new;
end $$;
create trigger polls_notify after insert on public.club_polls for each row execute function public.notify_poll();

-- ---------------------------------------------------------------------
-- 6. Student photo uploads: only into their own folder of a club that
--    takes student photos, and at most 12 files (6 photos) a day.
-- ---------------------------------------------------------------------
create or replace function public.student_may_upload(p_name text)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
declare parts text[] := string_to_array(p_name, '/'); cid bigint;
begin
  if coalesce(array_length(parts, 1), 0) <> 5 or parts[1] <> 'club' or parts[2] !~ '^\d{1,15}$' or parts[3] <> 'u-' || auth.uid() then return false; end if;
  cid := parts[2]::bigint;
  if not public.is_active_student() then return false; end if;
  if not exists (select 1 from public.clubs c where c.id = cid and c.is_active and c.features && array['discoveries', 'explore', 'library', 'projects']) then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'media' and starts_with(o.name, 'club/' || cid || '/u-' || auth.uid() || '/')
            and o.created_at > now() - interval '1 day') < 12;
end $$;
create policy "media files: students add to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.student_may_upload(name));
create policy "media files: students see own files" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'club' and (storage.foldername(name))[3] = 'u-' || auth.uid() and public.is_active_student());
create policy "media files: students delete own files" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'club' and (storage.foldername(name))[3] = 'u-' || auth.uid() and public.is_active_student());

create trigger club_posts_weekly_limit before insert on public.club_posts
  for each row execute function public.enforce_weekly_images();
create trigger club_posts_storage_limit before insert on public.club_posts
  for each row execute function public.check_club_storage();

revoke execute on all functions in schema public from public, anon;
