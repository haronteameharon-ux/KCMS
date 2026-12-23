-- =====================================================================
-- 07: Girls Club: Role models, Scholarships, Safety & support.
-- Run after 06_health_campus.sql.
--
-- Who sees what
--   Role models and scholarships: every logged-in account.
--   Safety & support info and stories: Girls Club members and the
--     club's own admins. Help contacts: everyone.
--   Stories are anonymous, even to the admin (like Ask the health club).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Role models (one photo + an interview)
-- ---------------------------------------------------------------------
create table public.role_models (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null default auth.uid(),
  name              text not null check (char_length(btrim(name)) between 2 and 80),
  kind              text not null check (kind in ('teacher', 'student', 'alumna', 'professional')),
  role              text not null check (char_length(btrim(role)) between 2 and 100),
  field             text not null default '' check (char_length(field) <= 40),
  quote             text not null default '' check (char_length(quote) <= 200),
  qa                jsonb not null default '[]'::jsonb,
  photo_path        text not null,
  photo_thumb_path  text not null,
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  created_at        timestamptz not null default now()
);
create index role_models_club_idx on public.role_models (club_id, created_at desc);

-- The interview: 1 to 8 questions, each { "q": "...", "a": "..." }.
create or replace function public.check_role_model()
returns trigger
language plpgsql set search_path = public
as $$
declare item jsonb;
begin
  if jsonb_typeof(new.qa) <> 'array' or jsonb_array_length(new.qa) not between 1 and 8 then
    raise exception 'Add 1 to 8 interview questions.';
  end if;
  for item in select * from jsonb_array_elements(new.qa) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'q') <> 'string' or jsonb_typeof(item -> 'a') <> 'string'
       or char_length(btrim(item ->> 'q')) not between 2 and 200 or char_length(btrim(item ->> 'a')) not between 1 and 1500 then
      raise exception 'Each question needs a question (up to 200 letters) and an answer (up to 1500).';
    end if;
  end loop;
  new.name := btrim(new.name); new.role := btrim(new.role); new.field := btrim(new.field); new.quote := btrim(new.quote);
  if tg_op = 'INSERT' then new.author_id := auth.uid(); new.created_at := now(); end if;
  return new;
end $$;
create trigger role_models_check before insert or update on public.role_models
  for each row execute function public.check_role_model();

create table public.role_model_inspired (
  model_id    bigint not null references public.role_models (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (model_id, user_id)
);

alter table public.role_models enable row level security;
alter table public.role_model_inspired enable row level security;
create policy "role models: everyone reads" on public.role_models for select to authenticated using (true);
create policy "role models: admin adds" on public.role_models for insert to authenticated
  with check (public.can_run(club_id, 'rolemodels'));
create policy "role models: admin edits" on public.role_models for update to authenticated
  using (public.can_run(club_id, 'rolemodels')) with check (public.can_run(club_id, 'rolemodels'));
create policy "role models: admin deletes" on public.role_models for delete to authenticated
  using (public.can_run(club_id, 'rolemodels'));
revoke update on public.role_models from authenticated, anon;
grant update (name, kind, role, field, quote, qa, photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.role_models to authenticated;

create policy "inspired: see own" on public.role_model_inspired for select to authenticated using (user_id = auth.uid());
create policy "inspired: students add" on public.role_model_inspired for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind());
create policy "inspired: take back" on public.role_model_inspired for delete to authenticated using (user_id = auth.uid());
revoke update on public.role_model_inspired from authenticated, anon;

create or replace function public.role_model_counts(cid bigint)
returns table (model_id bigint, inspired bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select m.id, count(i.user_id), coalesce(bool_or(i.user_id = auth.uid()), false)
    from public.role_models m left join public.role_model_inspired i on i.model_id = m.id
   where m.club_id = cid and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   group by m.id;
$$;

create or replace function public.notify_role_model()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'rolemodel', 'New role model: ' || left(new.name, 80),
    left(new.role, 140), public.club_link(new.club_id, 'rolemodels'));
  return new;
end $$;
create trigger role_models_notify after insert on public.role_models for each row execute function public.notify_role_model();

-- Students suggest someone to interview. The admin sees the suggestion, not who sent it.
create table public.role_model_suggestions (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  reason      text not null default '' check (char_length(reason) <= 300),
  created_at  timestamptz not null default now()
);
create or replace function public.prepare_suggestion()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.author_id := auth.uid(); new.created_at := now();
  new.name := btrim(new.name); new.reason := btrim(new.reason);
  if (select count(*) from public.role_model_suggestions where author_id = new.author_id and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Daily limit: you can suggest 3 people a day.';
  end if;
  return new;
end $$;
create trigger suggestions_prepare before insert on public.role_model_suggestions
  for each row execute function public.prepare_suggestion();
create or replace function public.notify_suggestion()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_admin_ids(new.club_id, 'rolemodels'), 'rolemodel', 'Role model suggestion: ' || left(new.name, 80),
    left(new.reason, 140), 'club-admin.html#rolemodels-admin');
  return new;
end $$;
create trigger suggestions_notify after insert on public.role_model_suggestions
  for each row execute function public.notify_suggestion();

alter table public.role_model_suggestions enable row level security;
create policy "suggestions: students send" on public.role_model_suggestions for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_member_kind() and public.club_has(club_id, 'rolemodels'));
revoke select, update, delete on public.role_model_suggestions from authenticated, anon;

create or replace function public.rm_suggestions(cid bigint)
returns table (id bigint, name text, reason text, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select s.id, s.name, s.reason, s.created_at from public.role_model_suggestions s
   where s.club_id = cid and public.can_run(cid, 'rolemodels') order by s.created_at desc;
$$;
create or replace function public.rm_suggestion_delete(sid bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.role_model_suggestions s where s.id = sid and public.can_run(s.club_id, 'rolemodels');
$$;

-- ---------------------------------------------------------------------
-- 2. Scholarships (one poster + the details)
-- ---------------------------------------------------------------------
create table public.scholarships (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null default auth.uid(),
  title             text not null check (char_length(btrim(title)) between 2 and 120),
  provider          text not null default '' check (char_length(provider) <= 120),
  benefit           text not null default '' check (char_length(benefit) <= 150),
  who_for           text not null default '' check (char_length(who_for) <= 400),
  grades            text not null default '' check (char_length(grades) <= 40),
  deadline          date,
  how_to_apply      text not null default '' check (char_length(how_to_apply) <= 2000),
  documents         text not null default '' check (char_length(documents) <= 1000),
  link              text not null default '' check (char_length(link) <= 500 and (link = '' or link ~* '^https?://[^\s]+$')),
  contact           text not null default '' check (char_length(contact) <= 150),
  photo_path        text not null,
  photo_thumb_path  text not null,
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  created_at        timestamptz not null default now()
);
create index scholarships_club_idx on public.scholarships (club_id, deadline);

create or replace function public.prepare_scholarship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.title := btrim(new.title);
  if tg_op = 'INSERT' then new.author_id := auth.uid(); new.created_at := now(); end if;
  return new;
end $$;
create trigger scholarships_prepare before insert or update on public.scholarships
  for each row execute function public.prepare_scholarship();

create table public.scholarship_saves (
  scholarship_id  bigint not null references public.scholarships (id) on delete cascade,
  user_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reminded        text[] not null default '{}',
  created_at      timestamptz not null default now(),
  primary key (scholarship_id, user_id)
);

alter table public.scholarships enable row level security;
alter table public.scholarship_saves enable row level security;
create policy "scholarships: everyone reads" on public.scholarships for select to authenticated using (true);
create policy "scholarships: admin adds" on public.scholarships for insert to authenticated
  with check (public.can_run(club_id, 'scholarships'));
create policy "scholarships: admin edits" on public.scholarships for update to authenticated
  using (public.can_run(club_id, 'scholarships')) with check (public.can_run(club_id, 'scholarships'));
create policy "scholarships: admin deletes" on public.scholarships for delete to authenticated
  using (public.can_run(club_id, 'scholarships'));
revoke update on public.scholarships from authenticated, anon;
grant update (title, provider, benefit, who_for, grades, deadline, how_to_apply, documents, link, contact,
  photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.scholarships to authenticated;

create policy "saves: see own" on public.scholarship_saves for select to authenticated using (user_id = auth.uid());
create policy "saves: students save" on public.scholarship_saves for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind() and reminded = '{}');
create policy "saves: unsave" on public.scholarship_saves for delete to authenticated using (user_id = auth.uid());
revoke update on public.scholarship_saves from authenticated, anon;

create or replace function public.scholarship_save_counts(cid bigint)
returns table (scholarship_id bigint, saves bigint)
language sql stable security definer set search_path = public
as $$
  select s.id, count(v.user_id) from public.scholarships s left join public.scholarship_saves v on v.scholarship_id = s.id
   where s.club_id = cid and public.can_run(cid, 'scholarships') group by s.id;
$$;

create or replace function public.notify_scholarship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'scholarship', 'New scholarship: ' || left(new.title, 100),
    case when new.deadline is null then left(new.benefit, 140) else 'Apply by ' || to_char(new.deadline, 'FMDD Mon YYYY') end,
    public.club_link(new.club_id, 'scholarships'));
  return new;
end $$;
create trigger scholarships_notify after insert on public.scholarships for each row execute function public.notify_scholarship();

-- Deadline reminders for saved scholarships: 7 days and 1 day before.
-- Runs every morning (pg_cron, below) and whenever someone opens the
-- Scholarships tab, so it works even without pg_cron. Each reminder is sent once.
create or replace function public.scholarship_reminders()
returns int
language plpgsql security definer set search_path = public
as $$
declare r record; today date; sent int := 0;
begin
  select (now() at time zone s.timezone)::date into today from public.app_settings s;
  for r in
    select v.scholarship_id, v.user_id, s.title, s.club_id, s.deadline - today as days_left,
           case when s.deadline - today <= 1 then '1' else '7' end as stage
      from public.scholarship_saves v join public.scholarships s on s.id = v.scholarship_id
     where s.deadline is not null and s.deadline - today between 0 and 7
       and not ((case when s.deadline - today <= 1 then '1' else '7' end) = any (v.reminded))
  loop
    -- Written directly (not notify_users), so the student who opens the tab gets her own reminder too.
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'scholarship',
      case when r.days_left = 0 then 'Last day to apply: ' when r.days_left = 1 then 'Tomorrow is the last day: '
           else r.days_left || ' days left to apply: ' end || left(r.title, 90),
      'You saved this scholarship.', public.club_link(r.club_id, 'scholarships')
      from public.profiles p where p.id = r.user_id and not p.is_disabled;
    update public.scholarship_saves set reminded = reminded || r.stage::text || case when r.stage = '1' then array['7'] else '{}'::text[] end
     where scholarship_id = r.scholarship_id and user_id = r.user_id;
    sent := sent + 1;
  end loop;
  return sent;
end $$;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('kcms-scholarship-reminders', '0 4 * * *', 'select public.scholarship_reminders()');
exception when others then
  raise notice 'pg_cron is not available: scholarship reminders will be sent when students open the Scholarships tab.';
end $$;

-- ---------------------------------------------------------------------
-- 3. Safety & support (text only, no photos)
-- ---------------------------------------------------------------------
-- Who may see the support pages of a club.
create or replace function public.can_see_support(cid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.club_has(cid, 'support')
     and (public.is_member(cid) or cid = public.my_club())
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled);
$$;

-- 3a. Info cards written by the admin: rights, body and health, staying safe, feeling well.
create table public.support_posts (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null default auth.uid(),
  topic       text not null check (topic in ('rights', 'body', 'safety', 'wellbeing')),
  title       text not null check (char_length(btrim(title)) between 3 and 100),
  body        text not null check (char_length(btrim(body)) between 10 and 3000),
  pinned      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index support_posts_club_idx on public.support_posts (club_id, created_at desc);
alter table public.support_posts enable row level security;
create policy "support posts: members read" on public.support_posts for select to authenticated using (public.can_see_support(club_id));
create policy "support posts: admin adds" on public.support_posts for insert to authenticated with check (public.can_run(club_id, 'support'));
create policy "support posts: admin edits" on public.support_posts for update to authenticated
  using (public.can_run(club_id, 'support')) with check (public.can_run(club_id, 'support'));
create policy "support posts: admin deletes" on public.support_posts for delete to authenticated using (public.can_run(club_id, 'support'));
revoke update on public.support_posts from authenticated, anon;
grant update (topic, title, body, pinned) on public.support_posts to authenticated;

create or replace function public.notify_support_post()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'support', 'New in Safety & support: ' || left(new.title, 100), '',
    public.club_link(new.club_id, 'support'));
  return new;
end $$;
create trigger support_posts_notify after insert on public.support_posts for each row execute function public.notify_support_post();

-- 3b. Help contacts: who to talk to. Everyone can read them.
create table public.support_contacts (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  detail      text not null default '' check (char_length(detail) <= 80),
  note        text not null default '' check (char_length(note) <= 150),
  urgent      boolean not null default false,
  position    int not null default 0,
  created_at  timestamptz not null default now()
);
alter table public.support_contacts enable row level security;
create policy "contacts: everyone reads" on public.support_contacts for select to authenticated using (true);
create policy "contacts: admin adds" on public.support_contacts for insert to authenticated with check (public.can_run(club_id, 'support'));
create policy "contacts: admin edits" on public.support_contacts for update to authenticated
  using (public.can_run(club_id, 'support')) with check (public.can_run(club_id, 'support'));
create policy "contacts: admin deletes" on public.support_contacts for delete to authenticated using (public.can_run(club_id, 'support'));
revoke update on public.support_contacts from authenticated, anon;
grant update (name, detail, note, urgent, position) on public.support_contacts to authenticated;

-- Starting contacts (the admin should put real names in). Used by 99 and by
-- existing databases.
create or replace function public.seed_support_contacts(cid bigint)
returns void
language sql security definer set search_path = public
as $$
  insert into public.support_contacts (club_id, name, detail, note, urgent, position)
  select cid, v.name, v.detail, v.note, v.urgent, v.position
    from (values
      ('A female teacher you trust', 'At school, any day', 'You can bring a friend with you.', false, 1),
      ('School director''s office', 'Main school building', 'For anything that needs the school to act.', false, 2),
      ('EWLA free help line', '7711', 'Free call. Legal help and advice for women and girls, in Tigrigna, Amharic and Afan Oromo.', false, 3),
      ('Police', '991', 'If you are in danger right now.', true, 4)
    ) as v (name, detail, note, urgent, position)
   where not exists (select 1 from public.support_contacts c where c.club_id = cid);
$$;
revoke execute on function public.seed_support_contacts(bigint) from public, anon, authenticated;

-- 3c. Stories and private messages, anonymous even to the admin.
--   good    = something good that happened (can be shared)
--   faced   = something I faced (can be shared, names removed)
--   talk    = just for the trusted adult; never shared
create table public.support_stories (
  id              bigint generated always as identity primary key,
  club_id         bigint not null references public.clubs (id) on delete cascade,
  author_id       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('good', 'faced', 'talk')),
  body            text not null check (char_length(btrim(body)) between 10 and 2000),
  shared_body     text check (char_length(shared_body) <= 2000),
  shared_at       timestamptz,
  private_reply   text check (char_length(private_reply) <= 1500),
  replied_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index support_stories_club_idx on public.support_stories (club_id, created_at desc);

create or replace function public.prepare_story()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.author_id := auth.uid(); new.created_at := now(); new.body := btrim(new.body);
  new.shared_body := null; new.shared_at := null; new.private_reply := null; new.replied_at := null;
  if (select count(*) from public.support_stories where author_id = new.author_id and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Daily limit: you can send 3 messages a day.';
  end if;
  return new;
end $$;
create trigger stories_prepare before insert on public.support_stories
  for each row execute function public.prepare_story();

-- The admin is told something arrived, never what it says (it may show on a lock screen).
create or replace function public.notify_story()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_admin_ids(new.club_id, 'support'), 'support',
    case new.kind when 'talk' then 'Someone wants to talk' else 'New story for Safety & support' end,
    'Open the inbox to read it.', 'club-admin.html#support-admin');
  return new;
end $$;
create trigger stories_notify after insert on public.support_stories
  for each row execute function public.notify_story();

alter table public.support_stories enable row level security;
create policy "stories: members send" on public.support_stories for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_member_kind() and public.is_member(club_id) and public.club_has(club_id, 'support'));
revoke select, update, delete on public.support_stories from authenticated, anon;

create table public.story_hearts (
  story_id    bigint not null references public.support_stories (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  primary key (story_id, user_id)
);
create or replace function public.can_heart(sid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.support_stories s where s.id = sid and s.shared_at is not null and public.can_see_support(s.club_id));
$$;
alter table public.story_hearts enable row level security;
create policy "hearts: see own" on public.story_hearts for select to authenticated using (user_id = auth.uid());
create policy "hearts: add" on public.story_hearts for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind() and public.can_heart(story_id));
create policy "hearts: take back" on public.story_hearts for delete to authenticated using (user_id = auth.uid());
revoke update on public.story_hearts from authenticated, anon;

-- Shared stories, for members. Never says who wrote it.
create or replace function public.support_feed(cid bigint)
returns table (id bigint, kind text, body text, shared_at timestamptz, hearts bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select s.id, s.kind, s.shared_body, s.shared_at,
         (select count(*) from public.story_hearts h where h.story_id = s.id),
         exists (select 1 from public.story_hearts h where h.story_id = s.id and h.user_id = auth.uid())
    from public.support_stories s
   where s.club_id = cid and s.shared_at is not null and public.can_see_support(cid)
   order by s.shared_at desc;
$$;

create or replace function public.my_support_stories(cid bigint)
returns table (id bigint, kind text, body text, shared boolean, private_reply text, created_at timestamptz, replied_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select s.id, s.kind, s.body, s.shared_at is not null, s.private_reply, s.created_at, s.replied_at
    from public.support_stories s where s.club_id = cid and s.author_id = auth.uid()
   order by s.created_at desc;
$$;

-- The admin's inbox: what was written, never who wrote it.
-- Messages nobody acted on are cleared after 60 days.
create or replace function public.support_inbox(cid bigint)
returns table (id bigint, kind text, body text, shared_body text, shared_at timestamptz, private_reply text,
               created_at timestamptz, replied_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  if not public.can_run(cid, 'support') then return; end if;
  delete from public.support_stories s
   where s.club_id = cid and s.shared_at is null and s.private_reply is null and s.created_at < now() - interval '60 days';
  return query
    select s.id, s.kind, s.body, s.shared_body, s.shared_at, s.private_reply, s.created_at, s.replied_at
      from public.support_stories s where s.club_id = cid
     order by (s.shared_at is null and s.private_reply is null) desc, (s.kind = 'talk') desc, s.created_at desc;
end $$;

-- Share a story (with names taken out) and/or reply privately to the writer.
create or replace function public.support_review(sid bigint, p_shared_body text, p_share boolean, p_private_reply text)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.support_stories; reply text := nullif(btrim(coalesce(p_private_reply, '')), ''); shared text := nullif(btrim(coalesce(p_shared_body, '')), '');
begin
  select * into s from public.support_stories where id = sid;
  if s.id is null or not public.can_run(s.club_id, 'support') then raise exception 'Not allowed'; end if;
  if char_length(coalesce(shared, '')) > 2000 or char_length(coalesce(reply, '')) > 1500 then raise exception 'Too long'; end if;
  if coalesce(p_share, false) and s.kind = 'talk' then raise exception 'Private messages are never shared.'; end if;
  if coalesce(p_share, false) and char_length(coalesce(shared, '')) < 10 then raise exception 'Write the story as it should be shared.'; end if;
  update public.support_stories set
    shared_body = case when coalesce(p_share, false) then shared else null end,
    shared_at = case when coalesce(p_share, false) then coalesce(s.shared_at, now()) else null end,
    private_reply = reply,
    replied_at = case when reply is distinct from s.private_reply then now() else s.replied_at end
   where id = sid;
  if reply is not null and reply is distinct from s.private_reply then
    perform public.notify_users(array[s.author_id], 'support', 'The Girls Club replied to you', '', public.club_link(s.club_id, 'support'));
  elsif coalesce(p_share, false) and s.shared_at is null then
    perform public.notify_users(array[s.author_id], 'support', 'Your story was shared', 'Thank you for helping other girls.', public.club_link(s.club_id, 'support'));
  end if;
end $$;

create or replace function public.support_delete(sid bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.support_stories s where s.id = sid and (s.author_id = auth.uid() or public.can_run(s.club_id, 'support'));
$$;

-- ---------------------------------------------------------------------
-- 4. Photo limit and storage include role model photos and scholarship posters
-- ---------------------------------------------------------------------
create or replace function public.images_used_this_week(uid uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select (
      (select count(*) from public.showcase_media m join public.showcase_posts p on p.id = m.post_id
        where p.author_id = uid and m.created_at >= public.week_start())
    + (select count(*) from public.news_articles where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.organizations where author_id = uid and photo_path is not null and created_at >= public.week_start())
    + (select count(*) from public.charity_needs where author_id = uid and cover_path is not null and created_at >= public.week_start())
    + (select count(*) from public.quizzes where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.fixit_photos where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.role_models where author_id = uid and created_at >= public.week_start())
    + (select count(*) from public.scholarships where author_id = uid and created_at >= public.week_start())
  )::int;
$$;
create trigger role_models_weekly_limit before insert or update of photo_path on public.role_models
  for each row execute function public.enforce_weekly_images();
create trigger scholarships_weekly_limit before insert or update of photo_path on public.scholarships
  for each row execute function public.enforce_weekly_images();

create or replace function public.club_bytes_used(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$
  select coalesce((select sum(bytes) from public.showcase_media where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.news_articles where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.organizations where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.charity_needs where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.quizzes where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.fixit_photos where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.role_models where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.scholarships where club_id = cid), 0);
$$;
create trigger role_models_storage_limit before insert or update of bytes on public.role_models
  for each row execute function public.check_club_storage();
create trigger scholarships_storage_limit before insert or update of bytes on public.scholarships
  for each row execute function public.check_club_storage();

-- Girls Club gets all three (existing databases; the seed does it for new ones).
update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['rolemodels', 'scholarships', 'support']) as f)
 where slug = 'girls';
select public.seed_support_contacts(id) from public.clubs where slug = 'girls';

-- ---------------------------------------------------------------------
-- 5. Safety net: no database function can be called without logging in.
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
