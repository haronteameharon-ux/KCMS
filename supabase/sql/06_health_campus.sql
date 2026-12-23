-- =====================================================================
-- 06: Health & Campus Club: Fix-it board, clean areas, campaigns,
--     Ask the health club, tip of the week.
-- Run after 05_trace_notifications.sql.
-- =====================================================================

-- A logged-in, active student or club admin (not the school admin).
create or replace function public.is_active_member_kind()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.profiles
                  where id = auth.uid() and not is_disabled and kind in ('student', 'club_admin'));
$$;

-- The current week's Monday, as a date, in the school's time zone.
create or replace function public.week_start_date()
returns date
language sql stable security definer set search_path = public
as $$
  select (date_trunc('week', now() at time zone s.timezone))::date from public.app_settings s;
$$;

-- ---------------------------------------------------------------------
-- 1. Fix-it board
-- ---------------------------------------------------------------------
create table public.fixit_reports (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  author_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  place        text not null check (char_length(btrim(place)) between 2 and 60),
  description  text not null check (char_length(btrim(description)) between 3 and 300),
  status       text not null default 'new' check (status in ('new', 'seen', 'fixing', 'fixed')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  fixed_at     timestamptz,
  updated_by   uuid references public.profiles (id) on delete set null
);
create index fixit_club_idx on public.fixit_reports (club_id, created_at desc);

create table public.fixit_metoo (
  report_id   bigint not null references public.fixit_reports (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (report_id, user_id)
);

-- Before / after photos, added by the admin. They count toward the weekly photo limit.
create table public.fixit_photos (
  id                bigint generated always as identity primary key,
  report_id         bigint not null references public.fixit_reports (id) on delete cascade,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  author_id         uuid references public.profiles (id) on delete set null default auth.uid(),
  kind              text not null check (kind in ('before', 'after')),
  photo_path        text not null,
  photo_thumb_path  text not null,
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  created_at        timestamptz not null default now()
);
create index fixit_photos_report_idx on public.fixit_photos (report_id);

create or replace function public.fixit_club(rid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select club_id from public.fixit_reports where id = rid; $$;

create or replace function public.prepare_fixit()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.status := 'new'; new.created_at := now(); new.updated_at := now();
    new.fixed_at := null; new.updated_by := null;
    new.place := btrim(new.place); new.description := btrim(new.description);
    if (select count(*) from public.fixit_reports where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Daily limit: you can send 5 reports a day.';
    end if;
  elsif new.status is distinct from old.status then
    new.updated_at := now(); new.updated_by := auth.uid();
    new.fixed_at := case when new.status = 'fixed' then now() else null end;
  end if;
  return new;
end $$;
create trigger fixit_prepare before insert or update on public.fixit_reports
  for each row execute function public.prepare_fixit();

create or replace function public.notify_fixit()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_users(public.club_admin_ids(new.club_id, 'fixit'), 'fixit', 'New Fix-it report: ' || new.place,
      new.description, 'club-admin.html#fixit-admin');
  elsif new.status is distinct from old.status then
    if new.status = 'fixed' then
      perform public.notify_users(
        array[new.author_id] || coalesce((select array_agg(user_id) from public.fixit_metoo where report_id = new.id), '{}'),
        'fixit', 'Fixed: ' || new.place, new.description, public.club_link(new.club_id, 'fixit'));
    elsif new.status in ('seen', 'fixing') then
      perform public.notify_users(array[new.author_id], 'fixit',
        case new.status when 'seen' then 'Your report was seen: ' else 'Being fixed: ' end || new.place,
        new.description, public.club_link(new.club_id, 'fixit'));
    end if;
  end if;
  return new;
end $$;
create trigger fixit_notify after insert or update of status on public.fixit_reports
  for each row execute function public.notify_fixit();

alter table public.fixit_reports enable row level security;
alter table public.fixit_metoo enable row level security;
alter table public.fixit_photos enable row level security;

create policy "fixit: own or admin" on public.fixit_reports for select to authenticated
  using (author_id = auth.uid() or public.can_run(club_id, 'fixit'));
create policy "fixit: students and club admins report" on public.fixit_reports for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_member_kind() and public.club_has(club_id, 'fixit'));
create policy "fixit: admin moves status" on public.fixit_reports for update to authenticated
  using (public.can_run(club_id, 'fixit')) with check (public.can_run(club_id, 'fixit'));
create policy "fixit: author withdraws new report or admin deletes" on public.fixit_reports for delete to authenticated
  using ((author_id = auth.uid() and status = 'new') or public.can_run(club_id, 'fixit'));
revoke update on public.fixit_reports from authenticated, anon;
grant update (status) on public.fixit_reports to authenticated;

create or replace function public.can_fixit_metoo(rid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.fixit_reports r where r.id = rid and r.status <> 'fixed' and r.author_id <> auth.uid());
$$;
create policy "fixit metoo: see own" on public.fixit_metoo for select to authenticated using (user_id = auth.uid());
create policy "fixit metoo: add" on public.fixit_metoo for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member_kind() and public.can_fixit_metoo(report_id));
create policy "fixit metoo: take back" on public.fixit_metoo for delete to authenticated using (user_id = auth.uid());
revoke update on public.fixit_metoo from authenticated, anon;

create policy "fixit photos: admin" on public.fixit_photos for select to authenticated using (public.can_run(club_id, 'fixit'));
create policy "fixit photos: admin adds" on public.fixit_photos for insert to authenticated
  with check (author_id = auth.uid() and public.can_run(club_id, 'fixit') and public.fixit_club(report_id) = club_id);
create policy "fixit photos: admin deletes" on public.fixit_photos for delete to authenticated using (public.can_run(club_id, 'fixit'));
revoke update on public.fixit_photos from authenticated, anon;

-- The board. Reporter names only for the admin. Fixed reports show for 30 days.
create or replace function public.list_fixit(cid bigint)
returns table (
  id bigint, place text, description text, status text, created_at timestamptz, updated_at timestamptz,
  fixed_at timestamptz, me_too int, i_me_too boolean, mine boolean, reporter text, reporter_grade text, photos jsonb
)
language plpgsql stable security definer set search_path = public
as $$
declare is_admin boolean := public.can_run(cid, 'fixit');
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and not p.is_disabled) then return; end if;
  return query
    select r.id, r.place, r.description, r.status, r.created_at, r.updated_at, r.fixed_at,
           (select count(*) from public.fixit_metoo m where m.report_id = r.id)::int,
           exists (select 1 from public.fixit_metoo m where m.report_id = r.id and m.user_id = auth.uid()),
           r.author_id = auth.uid(),
           case when is_admin then coalesce(nullif(p.full_name, ''), p.username) end,
           case when is_admin then p.grade end,
           coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'path', f.photo_path, 'thumb', f.photo_thumb_path,
                                                         'w', f.photo_width, 'h', f.photo_height) order by f.created_at)
                       from public.fixit_photos f where f.report_id = r.id), '[]'::jsonb)
      from public.fixit_reports r
      left join public.profiles p on p.id = r.author_id
     where r.club_id = cid and (r.status <> 'fixed' or r.fixed_at > now() - interval '30 days')
     order by r.created_at desc;
end $$;

-- Old fixed reports: the admin's page removes their photo files, then the rows.
create or replace function public.fixit_expired(cid bigint)
returns table (report_id bigint, paths text[])
language sql stable security definer set search_path = public
as $$
  select r.id, coalesce(array_agg(f.photo_path) filter (where f.id is not null), '{}')
              || coalesce(array_agg(f.photo_thumb_path) filter (where f.id is not null), '{}')
    from public.fixit_reports r
    left join public.fixit_photos f on f.report_id = r.id
   where r.club_id = cid and public.can_run(cid, 'fixit') and r.status = 'fixed' and r.fixed_at <= now() - interval '30 days'
   group by r.id;
$$;

-- ---------------------------------------------------------------------
-- 2. Clean areas: each class has its own cleaning area, scored 1-10 every week
-- ---------------------------------------------------------------------
create table public.clean_classes (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 20),
  area_name   text not null check (char_length(btrim(area_name)) between 2 and 60),
  created_at  timestamptz not null default now(),
  unique (club_id, name)
);

create table public.clean_scores (
  class_id    bigint not null references public.clean_classes (id) on delete cascade,
  week_start  date not null check (extract(isodow from week_start) = 1),
  score       int not null check (score between 1 and 10),
  note        text not null default '' check (char_length(note) <= 200),
  scored_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  scored_at   timestamptz not null default now(),
  primary key (class_id, week_start)
);

create table public.clean_winners (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  month       date not null check (extract(day from month) = 1),
  class_name  text not null,
  area_name   text not null,
  average     numeric(4, 2) not null,
  weeks       int not null,
  awarded_at  timestamptz not null default now(),
  unique (club_id, month, class_name)
);

create or replace function public.clean_class_club(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select club_id from public.clean_classes where id = cid; $$;

create or replace function public.check_clean_score()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.week_start > public.week_start_date() then raise exception 'You can''t score a week that hasn''t started.'; end if;
  new.scored_by := auth.uid(); new.scored_at := now();
  return new;
end $$;
create trigger clean_scores_check before insert or update on public.clean_scores
  for each row execute function public.check_clean_score();

alter table public.clean_classes enable row level security;
alter table public.clean_scores enable row level security;
alter table public.clean_winners enable row level security;
create policy "clean classes: everyone reads" on public.clean_classes for select to authenticated using (true);
create policy "clean classes: admin adds" on public.clean_classes for insert to authenticated with check (public.can_run(club_id, 'clean'));
create policy "clean classes: admin edits" on public.clean_classes for update to authenticated
  using (public.can_run(club_id, 'clean')) with check (public.can_run(club_id, 'clean'));
create policy "clean classes: admin deletes" on public.clean_classes for delete to authenticated using (public.can_run(club_id, 'clean'));
create policy "clean scores: everyone reads" on public.clean_scores for select to authenticated using (true);
create policy "clean scores: admin scores" on public.clean_scores for insert to authenticated
  with check (public.can_run(public.clean_class_club(class_id), 'clean'));
create policy "clean scores: admin changes" on public.clean_scores for update to authenticated
  using (public.can_run(public.clean_class_club(class_id), 'clean')) with check (public.can_run(public.clean_class_club(class_id), 'clean'));
create policy "clean scores: admin deletes" on public.clean_scores for delete to authenticated
  using (public.can_run(public.clean_class_club(class_id), 'clean'));
create policy "clean winners: everyone reads" on public.clean_winners for select to authenticated using (true);
revoke insert, update, delete on public.clean_winners from authenticated, anon;

-- Record the winners of every finished month that has scores (ties: all top classes win).
-- Called when the Clean areas or Collection tab opens. Winners are kept forever.
create or replace function public.clean_finalize(cid bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare this_month date := (select date_trunc('month', now() at time zone timezone)::date from public.app_settings);
begin
  insert into public.clean_winners (club_id, month, class_name, area_name, average, weeks)
  select cid, m.month, m.name, m.area_name, m.avg, m.weeks
    from (
      select g.*, rank() over (partition by g.month order by g.avg desc) as rk
        from (
          select date_trunc('month', s.week_start)::date as month, c.name, c.area_name,
                 round(avg(s.score), 2) as avg, count(*)::int as weeks
            from public.clean_scores s join public.clean_classes c on c.id = s.class_id
           where c.club_id = cid and s.week_start < this_month
           group by date_trunc('month', s.week_start), c.name, c.area_name
        ) g
    ) m
   where m.rk = 1
     and not exists (select 1 from public.clean_winners w where w.club_id = cid and w.month = m.month)
  on conflict do nothing;
end $$;

-- ---------------------------------------------------------------------
-- 3. Campaigns and volunteer sign-up
-- ---------------------------------------------------------------------
create table public.campaigns (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  author_id    uuid references public.profiles (id) on delete set null default auth.uid(),
  kind         text not null default 'cleanup' check (kind in ('cleanup', 'planting', 'other')),
  title        text not null check (char_length(btrim(title)) between 3 and 80),
  description  text not null default '' check (char_length(description) <= 600),
  place        text not null check (char_length(btrim(place)) between 2 and 80),
  starts_at    timestamptz not null,
  spots        int not null check (spots between 1 and 500),
  closed       boolean not null default false,
  created_at   timestamptz not null default now()
);
create index campaigns_club_idx on public.campaigns (club_id, starts_at desc);

create table public.campaign_signups (
  campaign_id  bigint not null references public.campaigns (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  attended     boolean not null default false,
  created_at   timestamptz not null default now(),
  primary key (campaign_id, user_id)
);
create index campaign_signups_user_idx on public.campaign_signups (user_id);

create or replace function public.campaign_club(cid bigint)
returns bigint
language sql stable security definer set search_path = public
as $$ select club_id from public.campaigns where id = cid; $$;

create or replace function public.campaign_has_room(cid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.campaigns c
                  where c.id = cid and not c.closed and c.starts_at > now()
                    and (select count(*) from public.campaign_signups s where s.campaign_id = c.id) < c.spots);
$$;
create or replace function public.campaign_not_started(cid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.campaigns where id = cid and starts_at > now()); $$;

create or replace function public.prepare_signup()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then new.attended := false; new.created_at := now(); end if;
  return new;
end $$;
create trigger signups_prepare before insert on public.campaign_signups
  for each row execute function public.prepare_signup();

create or replace function public.notify_campaign()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_table_name = 'campaigns' then
    perform public.notify_users(public.club_member_ids(new.club_id), 'campaign',
      case new.kind when 'planting' then 'Tree planting: ' when 'cleanup' then 'Cleanup day: ' else 'New campaign: ' end || new.title,
      new.place || ', ' || to_char(new.starts_at at time zone (select timezone from public.app_settings), 'Dy DD Mon, HH24:MI') || '. Sign up on the club page.',
      public.club_link(new.club_id, 'campaigns'));
  elsif new.attended and not old.attended then
    perform public.notify_users(array[new.user_id], 'campaign', 'Thank you for helping!',
      (select title from public.campaigns where id = new.campaign_id), public.club_link(public.campaign_club(new.campaign_id), 'campaigns'));
  end if;
  return new;
end $$;
create trigger campaigns_notify after insert on public.campaigns for each row execute function public.notify_campaign();
create trigger signups_notify after update of attended on public.campaign_signups for each row execute function public.notify_campaign();

alter table public.campaigns enable row level security;
alter table public.campaign_signups enable row level security;
create policy "campaigns: everyone reads" on public.campaigns for select to authenticated using (true);
create policy "campaigns: admin adds" on public.campaigns for insert to authenticated with check (public.can_run(club_id, 'campaigns'));
create policy "campaigns: admin edits" on public.campaigns for update to authenticated
  using (public.can_run(club_id, 'campaigns')) with check (public.can_run(club_id, 'campaigns'));
create policy "campaigns: admin deletes" on public.campaigns for delete to authenticated using (public.can_run(club_id, 'campaigns'));
create policy "signups: own or admin" on public.campaign_signups for select to authenticated
  using (user_id = auth.uid() or public.can_run(public.campaign_club(campaign_id), 'campaigns'));
create policy "signups: students sign up while there is room" on public.campaign_signups for insert to authenticated
  with check (user_id = auth.uid() and public.my_kind() = 'student' and public.campaign_has_room(campaign_id));
create policy "signups: cancel before it starts, or admin removes" on public.campaign_signups for delete to authenticated
  using ((user_id = auth.uid() and not attended and public.campaign_not_started(campaign_id))
         or public.can_run(public.campaign_club(campaign_id), 'campaigns'));
create policy "signups: admin marks who came" on public.campaign_signups for update to authenticated
  using (public.can_run(public.campaign_club(campaign_id), 'campaigns'))
  with check (public.can_run(public.campaign_club(campaign_id), 'campaigns'));
revoke update on public.campaign_signups from authenticated, anon;
grant update (attended) on public.campaign_signups to authenticated;

-- The campaigns admin needs helpers' names (club members or not).
create policy "profiles: campaign admin sees helpers" on public.profiles for select to authenticated
  using (exists (select 1 from public.campaign_signups s join public.campaigns c on c.id = s.campaign_id
                  where s.user_id = profiles.id and public.can_run(c.club_id, 'campaigns')));

create or replace function public.campaign_counts(cid bigint)
returns table (campaign_id bigint, taken int, came int)
language sql stable security definer set search_path = public
as $$
  select c.id, count(s.user_id)::int, count(s.user_id) filter (where s.attended)::int
    from public.campaigns c left join public.campaign_signups s on s.campaign_id = c.id
   where c.club_id = cid group by c.id;
$$;

-- Top 10 helpers (campaigns they actually came to) since a date.
create or replace function public.top_helpers(cid bigint, since timestamptz default '-infinity')
returns table (full_name text, grade text, helped int)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(p.full_name, ''), p.username), p.grade, count(*)::int
    from public.campaign_signups s
    join public.campaigns c on c.id = s.campaign_id
    join public.profiles p on p.id = s.user_id and not p.is_disabled
   where c.club_id = cid and s.attended and c.starts_at >= since
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   group by p.id, p.full_name, p.username, p.grade
   order by 3 desc, 1
   limit 10;
$$;

-- ---------------------------------------------------------------------
-- 4. Ask the health club (anonymous, even to the admin)
-- ---------------------------------------------------------------------
create table public.health_questions (
  id               bigint generated always as identity primary key,
  club_id          bigint not null references public.clubs (id) on delete cascade,
  author_id        uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  question         text not null check (char_length(btrim(question)) between 5 and 500),
  public_question  text check (char_length(public_question) <= 500),
  answer           text check (char_length(answer) <= 2000),
  is_public        boolean not null default false,
  private_reply    text check (char_length(private_reply) <= 1000),
  created_at       timestamptz not null default now(),
  answered_at      timestamptz
);
create index health_questions_club_idx on public.health_questions (club_id, created_at desc);

create or replace function public.prepare_question()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.author_id := auth.uid();
  new.created_at := now();
  new.question := btrim(new.question);
  new.public_question := null; new.answer := null; new.is_public := false; new.private_reply := null; new.answered_at := null;
  if (select count(*) from public.health_questions where author_id = new.author_id and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Daily limit: you can ask 3 questions a day.';
  end if;
  return new;
end $$;
create trigger questions_prepare before insert on public.health_questions
  for each row execute function public.prepare_question();

create or replace function public.notify_question()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_admin_ids(new.club_id, 'ask'), 'ask', 'New question for the health club',
    left(new.question, 140), 'club-admin.html#ask-admin');
  return new;
end $$;
create trigger questions_notify after insert on public.health_questions
  for each row execute function public.notify_question();

-- Nobody reads this table directly: only through the functions below,
-- which never return who asked.
alter table public.health_questions enable row level security;
create policy "questions: students and club admins ask" on public.health_questions for insert to authenticated
  with check (author_id = auth.uid() and public.is_active_member_kind() and public.club_has(club_id, 'ask'));
revoke select, update, delete on public.health_questions from authenticated, anon;

create or replace function public.ask_faq(cid bigint)
returns table (id bigint, question text, answer text, answered_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select q.id, coalesce(nullif(q.public_question, ''), q.question), q.answer, q.answered_at
    from public.health_questions q
   where q.club_id = cid and q.is_public and q.answer is not null
     and exists (select 1 from public.profiles me where me.id = auth.uid() and not me.is_disabled)
   order by q.answered_at desc;
$$;

create or replace function public.my_questions(cid bigint)
returns table (id bigint, question text, answer text, is_public boolean, private_reply text, created_at timestamptz, answered_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select q.id, q.question, q.answer, q.is_public, q.private_reply, q.created_at, q.answered_at
    from public.health_questions q
   where q.club_id = cid and q.author_id = auth.uid()
   order by q.created_at desc;
$$;

create or replace function public.ask_inbox(cid bigint)
returns table (id bigint, question text, public_question text, answer text, is_public boolean, private_reply text,
               created_at timestamptz, answered_at timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  if not public.can_run(cid, 'ask') then return; end if;
  delete from public.health_questions q
   where q.club_id = cid and q.answer is null and q.private_reply is null and q.created_at < now() - interval '30 days';
  return query
    select q.id, q.question, q.public_question, q.answer, q.is_public, q.private_reply, q.created_at, q.answered_at
      from public.health_questions q where q.club_id = cid
     order by (q.answer is null and q.private_reply is null) desc, q.created_at desc;
end $$;

-- Answer publicly (optionally with a reworded question) and/or reply privately.
create or replace function public.ask_reply(qid bigint, p_public_question text, p_answer text, p_public boolean, p_private_reply text)
returns void
language plpgsql security definer set search_path = public
as $$
declare q public.health_questions;
begin
  select * into q from public.health_questions where id = qid;
  if q.id is null or not public.can_run(q.club_id, 'ask') then raise exception 'Not allowed'; end if;
  if char_length(coalesce(p_answer, '')) > 2000 or char_length(coalesce(p_private_reply, '')) > 1000
     or char_length(coalesce(p_public_question, '')) > 500 then raise exception 'Too long'; end if;
  if p_public and char_length(btrim(coalesce(p_answer, ''))) < 3 then raise exception 'Write an answer before making it public.'; end if;
  update public.health_questions set
    public_question = nullif(btrim(coalesce(p_public_question, '')), ''),
    answer = nullif(btrim(coalesce(p_answer, '')), ''),
    is_public = coalesce(p_public, false),
    private_reply = nullif(btrim(coalesce(p_private_reply, '')), ''),
    answered_at = now()
   where id = qid;
  -- Tell the person who asked, without anyone learning who that is.
  if nullif(btrim(coalesce(p_private_reply, '')), '') is distinct from q.private_reply and nullif(btrim(coalesce(p_private_reply, '')), '') is not null then
    perform public.notify_users(array[q.author_id], 'ask', 'The health club replied to your question', '', public.club_link(q.club_id, 'ask'));
  elsif coalesce(p_public, false) and not q.is_public then
    perform public.notify_users(array[q.author_id], 'ask', 'Your question was answered', '', public.club_link(q.club_id, 'ask'));
  end if;
end $$;

create or replace function public.ask_delete(qid bigint)
returns void
language sql security definer set search_path = public
as $$
  delete from public.health_questions q
   where q.id = qid and (q.author_id = auth.uid() or public.can_run(q.club_id, 'ask'));
$$;

-- ---------------------------------------------------------------------
-- 5. Health tip of the week (text cards, no photos)
-- ---------------------------------------------------------------------
create table public.health_tips (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null default auth.uid(),
  body        text not null check (char_length(btrim(body)) between 3 and 280),
  style       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index health_tips_club_idx on public.health_tips (club_id, created_at desc);
alter table public.health_tips enable row level security;
create policy "tips: everyone reads" on public.health_tips for select to authenticated using (true);
create policy "tips: admin adds" on public.health_tips for insert to authenticated with check (public.can_run(club_id, 'tips'));
create policy "tips: admin edits" on public.health_tips for update to authenticated
  using (public.can_run(club_id, 'tips')) with check (public.can_run(club_id, 'tips'));
create policy "tips: admin deletes" on public.health_tips for delete to authenticated using (public.can_run(club_id, 'tips'));

create or replace function public.notify_tip()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'tip', 'Health tip of the week', left(new.body, 140),
    public.club_link(new.club_id, 'tips'));
  return new;
end $$;
create trigger tips_notify after insert on public.health_tips for each row execute function public.notify_tip();

-- ---------------------------------------------------------------------
-- 6. Photo limit and storage include the Fix-it photos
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
  )::int;
$$;
create trigger fixit_photos_weekly_limit before insert on public.fixit_photos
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
       + coalesce((select sum(bytes) from public.fixit_photos where club_id = cid), 0);
$$;
create trigger fixit_photos_storage_limit before insert on public.fixit_photos
  for each row execute function public.check_club_storage();

-- Health & Campus Club gets all five (existing databases; the seed does it for new ones).
update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['fixit', 'clean', 'campaigns', 'ask', 'tips']) as f)
 where slug = 'health-campus';

-- ---------------------------------------------------------------------
-- 7. Safety net: no database function can be called without logging in
-- (01 already does this for new installs; this also covers older ones).
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
