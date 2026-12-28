-- =====================================================================
-- KCMS 23: Civics & Ethics Club.
--   * Ideas and ethical experiences show at once. The admin is told about
--     each new one, sees who wrote it (Show name), can take it down and can
--     ban the writer. Students can report one; 3 reports hide it until the
--     admin has looked.
--   * Students can send a quote with who said it. The admin approves it first.
-- Ideas of the other clubs still wait for approval.
-- Run it once, after 22_phone_telegram.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Posts that show at once
-- ---------------------------------------------------------------------
create or replace function public.post_is_live(cid bigint, p_kind text)
returns boolean
language sql stable security definer set search_path = public
as $$ select p_kind = 'ethics' or (p_kind = 'idea' and exists (select 1 from public.clubs where id = cid and 'ethics' = any (features))); $$;

-- Changes one place in a function that exists, and stops if that place is not there.
create or replace function pg_temp.patch(fn text, was text, now_ text)
returns void language plpgsql as $$
declare def text;
begin
  select pg_get_functiondef(oid) into strict def from pg_proc where proname = fn and pronamespace = 'public'::regnamespace;
  if (length(def) - length(replace(def, was, ''))) <> length(was) then raise exception 'KCMS 23: % is not as expected', fn; end if;
  execute replace(def, was, now_);
end $$;

select pg_temp.patch('prepare_club_post',
  $a$new.status := case when is_admin then 'approved' else 'pending' end;$a$,
  $b$new.status := case when is_admin or public.post_is_live(new.club_id, new.kind) then 'approved' else 'pending' end;
  if new.status = 'approved' then new.decided_at := now(); end if;$b$);
-- An approved post that the admin takes away again was "taken down".
select pg_temp.patch('post_decide',
  $a$|| ' was not approved', left(coalesce(p_note, ''), 200), tab);$a$,
  $b$|| case p.status when 'approved' then ' was taken down' else ' was not approved' end, left(coalesce(p_note, ''), 200), tab);$b$);

create or replace function public.notify_club_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare said text := coalesce(nullif(new.title, ''), new.extra ->> 'said', new.body);
begin
  if new.status = 'pending' then
    perform public.notify_users(public.club_admin_ids(new.club_id, public.post_feature(new.kind)), 'post',
      'New ' || public.post_word(new.kind) || ' to check', left(said, 140), 'club-admin.html#posts-admin');
  elsif not coalesce(public.can_run(new.club_id, public.post_feature(new.kind)), false) then
    perform public.notify_users(public.club_admin_ids(new.club_id, public.post_feature(new.kind)), 'post',
      'New ' || case new.kind when 'ethics' then 'ethical experience' else public.post_word(new.kind) end || ' posted', left(said, 140), 'club-admin.html#posts-admin');
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 2. Reporting a post that nobody checked
-- ---------------------------------------------------------------------
alter table public.content_reports drop constraint content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check check (kind in ('comment', 'line', 'game', 'post'));
create or replace function public.post_is_public(pid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.club_posts p where p.id = pid and p.status = 'approved' and public.club_has(p.club_id, public.post_feature(p.kind))
    and public.report_count('post', p.id) < 3);
$$;
select pg_temp.patch('report_content',
  $a$  if cid is null then raise exception 'It was already removed.'; end if;$a$,
  $b$  if p_kind = 'post' then
    select p.club_id, public.post_feature(p.kind) into cid, feature from public.club_posts p
     where p.id = p_item and public.post_is_live(p.club_id, p.kind) and public.post_is_public(p.id) and p.author_id <> auth.uid();
  end if;
  if cid is null then raise exception 'It was already removed.'; end if;$b$);
create or replace function public.reports_clear(p_kind text, p_item bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.content_reports r where r.kind = p_kind and r.item_id = p_item and case p_kind
    when 'comment' then exists (select 1 from public.club_post_comments c join public.club_posts p on p.id = c.post_id where c.id = p_item and public.can_run(p.club_id, public.post_feature(p.kind)))
    when 'post' then exists (select 1 from public.club_posts p where p.id = p_item and public.can_run(p.club_id, public.post_feature(p.kind)))
    when 'line' then exists (select 1 from public.chain_lines l join public.chain_stories s on s.id = l.story_id where l.id = p_item and public.can_run(s.club_id, 'story'))
    else exists (select 1 from public.guess_games g where g.id = p_item and public.can_run(g.club_id, 'guessing')) end;
$$;
-- How many reports each post of my club has.
create or replace function public.post_reports(cid bigint)
returns table (post_id bigint, reports int)
language sql stable security definer set search_path = public
as $$
  select p.id, public.report_count('post', p.id) from public.club_posts p
   where p.club_id = cid and public.can_run(cid, public.post_feature(p.kind)) and public.report_count('post', p.id) > 0;
$$;

-- ---------------------------------------------------------------------
-- 3. Quotes from students
-- ---------------------------------------------------------------------
create table public.quote_suggestions (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 3 and 500),
  source      text not null check (char_length(btrim(source)) between 2 and 150),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note  text not null default '' check (char_length(admin_note) <= 200),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);
create index quote_suggestions_idx on public.quote_suggestions (club_id, status, id);
create index quote_suggestions_author_idx on public.quote_suggestions (author_id);
alter table public.quote_suggestions enable row level security;
revoke all on public.quote_suggestions from public, anon, authenticated;       -- only through the functions below

create or replace function public.quote_send(cid bigint, p_body text, p_source text)
returns void
language plpgsql security definer set search_path = public
as $$
declare b text := btrim(coalesce(p_body, '')); s text := btrim(coalesce(p_source, ''));
begin
  if not public.is_active_student() or not public.club_has(cid, 'rights') then raise exception 'Not allowed'; end if;
  if char_length(b) not between 3 and 500 then raise exception 'Write the quote, up to 500 letters.'; end if;
  if char_length(s) not between 2 and 150 then raise exception 'Write who said or wrote it.'; end if;
  if (select count(*) from public.quote_suggestions where author_id = auth.uid() and created_at > now() - interval '1 day') >= 5 then raise exception 'Daily limit: you can send 5 a day.'; end if;
  if exists (select 1 from public.civics_cards c where c.club_id = cid and c.kind = 'quote' and lower(btrim(c.body)) = lower(b))
    or exists (select 1 from public.quote_suggestions q where q.club_id = cid and q.status = 'pending' and q.author_id = auth.uid() and lower(btrim(q.body)) = lower(b)) then
    raise exception 'This quote is already here.'; end if;
  insert into public.quote_suggestions (club_id, author_id, body, source) values (cid, auth.uid(), b, s);
  perform public.notify_users(public.club_admin_ids(cid, 'rights'), 'quote', 'New quote to check', left(b || ' (' || s || ')', 200), 'club-admin.html#rights-admin');
end $$;

create or replace function public.quotes_mine(cid bigint)
returns table (id bigint, body text, source text, status text, admin_note text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select q.id, q.body, q.source, q.status, q.admin_note, q.created_at from public.quote_suggestions q
   where q.club_id = cid and q.author_id = auth.uid() and q.status <> 'approved' and public.my_kind() is not null order by q.id desc limit 20;
$$;
create or replace function public.quotes_to_check(cid bigint)
returns table (id bigint, body text, source text, created_at timestamptz, author text, username text, grade text)
language sql stable security definer set search_path = public
as $$
  select q.id, q.body, q.source, q.created_at, coalesce(nullif(u.full_name, ''), u.username), u.username, u.grade
    from public.quote_suggestions q join public.profiles u on u.id = q.author_id
   where q.club_id = cid and q.status = 'pending' and public.can_run(cid, 'rights') order by q.id;
$$;
-- Approve (the admin may correct the words) or not.
create or replace function public.quote_decide(qid bigint, p_ok boolean, p_body text default null, p_source text default null, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare q public.quote_suggestions; b text; s text;
begin
  select * into q from public.quote_suggestions where id = qid for update;
  if q.id is null or not coalesce(public.can_run(q.club_id, 'rights'), false) then raise exception 'Not allowed'; end if;
  if q.status <> 'pending' then raise exception 'This quote was already checked.'; end if;
  if p_ok then
    b := coalesce(nullif(btrim(p_body), ''), q.body); s := coalesce(nullif(btrim(p_source), ''), q.source);
    insert into public.civics_cards (club_id, kind, body, source) values (q.club_id, 'quote', b, s);
    update public.quote_suggestions set status = 'approved', body = b, source = s, decided_at = now() where id = qid;
    perform public.notify_users(array[q.author_id], 'quote', 'Your quote was approved', left(b, 140), public.club_link(q.club_id, 'rights'));
  else
    update public.quote_suggestions set status = 'rejected', admin_note = left(btrim(coalesce(p_note, '')), 200), decided_at = now() where id = qid;
    perform public.notify_users(array[q.author_id], 'quote', 'Your quote was not approved', left(btrim(coalesce(p_note, '')), 200), public.club_link(q.club_id, 'rights'));
  end if;
end $$;
create or replace function public.quote_delete(qid bigint)
returns void
language sql security definer set search_path = public
as $$ delete from public.quote_suggestions where id = qid and author_id = auth.uid() and status <> 'approved' and public.my_kind() is not null; $$;

-- The ban button on a quote, and the counts of what waits.
select pg_temp.patch('student_ban',
  $a$    when 'game' then select$a$,
  $b$    when 'quote' then select q.author_id into uid from public.quote_suggestions q where q.id = p_item::bigint and q.club_id = cid and public.can_run(cid, 'rights');
    when 'game' then select$b$);
select pg_temp.patch('club_pulse',
  $a$    ) as t (pos, key, n) where t.n > 0))$a$,
  $b$      , (8, 'quotes',     (select count(*) from public.quote_suggestions where club_id = cid and status = 'pending' and public.can_run(cid, 'rights')))
    ) as t (pos, key, n) where t.n > 0))$b$);
select pg_temp.patch('school_pulse',
  $a$(select count(*) from public.club_posts where status = 'pending')$a$,
  $b$(select count(*) from public.club_posts where status = 'pending') + (select count(*) from public.quote_suggestions where status = 'pending')$b$);

update public.faq_items set answer = 'In most clubs the admin checks each one before others see it. Your own list shows whether it is waiting, approved or not approved, and why. Ideas and experiences in the Civics & Ethics Club show at once.'
 where question = 'I sent an idea, a photo or a story, but I can''t see it.' and answer like 'The club admin checks each one before others see it.%';

revoke execute on all functions in schema public from public, anon;
