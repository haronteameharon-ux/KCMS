-- =====================================================================
-- 12: Science & Innovation Club: projects, classes & competitions,
--     weekly challenges, the lab (equipment and "what can we build?").
-- Run after 11_boards_polls.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Projects: a member registers one, the admin approves it, the team
--    ticks steps and writes progress notes until it is done.
-- ---------------------------------------------------------------------
create table public.projects (
  id                bigint generated always as identity primary key,
  club_id           bigint not null references public.clubs (id) on delete cascade,
  owner_id          uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title             text not null check (char_length(btrim(title)) between 3 and 100),
  category          text not null check (category in ('robotics', 'software', 'electronics', 'biology', 'chemistry', 'physics', 'maths', 'environment', 'other')),
  team              text not null check (char_length(btrim(team)) between 2 and 300),
  description       text not null check (char_length(btrim(description)) between 10 and 1500),
  stage             text not null default 'idea' check (stage in ('idea', 'building', 'done')),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note        text not null default '' check (char_length(admin_note) <= 300),
  photo_path        text check (char_length(photo_path) <= 300),
  photo_thumb_path  text check (char_length(photo_thumb_path) <= 300),
  photo_width       int,
  photo_height      int,
  bytes             bigint not null default 0 check (bytes >= 0),
  author_id         uuid references public.profiles (id) on delete set null,   -- who added the photo (weekly limit)
  photo_at          timestamptz,
  created_at        timestamptz not null default now(),
  done_at           timestamptz,
  check ((photo_path is null) = (photo_thumb_path is null))
);
create index projects_club_idx on public.projects (club_id, status, created_at desc);

create or replace function public.prepare_project()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare is_admin boolean := coalesce(public.can_run(new.club_id, 'projects'), false);
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid(); new.created_at := now(); new.done_at := null; new.stage := 'idea'; new.admin_note := '';
    new.status := case when is_admin then 'approved' else 'pending' end;
    if not is_admin and (select count(*) from public.projects where owner_id = auth.uid() and status <> 'rejected' and stage <> 'done') >= 3 then
      raise exception 'You can run 3 projects at a time. Finish one first.';
    end if;
  else
    if not is_admin then
      new.admin_note := old.admin_note;
      new.status := case when old.status = 'rejected' then 'pending' else old.status end;   -- fixing it sends it back to be checked
      if new.stage is distinct from old.stage and old.status <> 'approved' then raise exception 'Wait until the project is approved.'; end if;
    end if;
    if new.stage = 'done' and old.stage <> 'done' then new.done_at := now(); elsif new.stage <> 'done' then new.done_at := null; end if;
  end if;
  if new.photo_path is not null and (tg_op = 'INSERT' or new.photo_path is distinct from old.photo_path) then
    if not starts_with(new.photo_path, 'club/' || new.club_id || '/') or not starts_with(new.photo_thumb_path, 'club/' || new.club_id || '/')
       or (not is_admin and not starts_with(new.photo_path, 'club/' || new.club_id || '/u-' || auth.uid() || '/')) then
      raise exception 'This photo can''t be used here.';
    end if;
    new.author_id := auth.uid(); new.photo_at := now();
  end if;
  return new;
end $$;
create trigger projects_prepare before insert or update on public.projects for each row execute function public.prepare_project();

create or replace function public.notify_project()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare link text := public.club_link(new.club_id, 'projects');
begin
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status <> 'pending') then
    perform public.notify_users(public.club_admin_ids(new.club_id, 'projects'), 'project', 'Project to check: ' || left(new.title, 100), left(new.team, 140), 'club-admin.html#projects-admin');
  elsif tg_op = 'UPDATE' and new.status <> old.status then
    perform public.notify_users(array[new.owner_id], 'project',
      case new.status when 'approved' then 'Project approved: ' else 'Project not approved: ' end || left(new.title, 100), left(new.admin_note, 200), link);
  end if;
  if tg_op = 'UPDATE' and new.stage = 'done' and old.stage <> 'done' then
    perform public.notify_users(public.club_member_ids(new.club_id), 'project', 'Finished project: ' || left(new.title, 100), 'By ' || left(new.team, 120), link);
  end if;
  return new;
end $$;
create trigger projects_notify after insert or update on public.projects for each row execute function public.notify_project();

create or replace function public.project_open_to_me(pid bigint)
returns boolean   -- may I change this project's steps and notes?
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.projects p where p.id = pid
    and ((p.owner_id = auth.uid() and p.status = 'approved' and public.is_active_student()) or public.can_run(p.club_id, 'projects')));
$$;
create or replace function public.project_visible(pid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.projects p where p.id = pid and public.my_kind() is not null
    and (p.status = 'approved' or p.owner_id = auth.uid() or public.can_run(p.club_id, 'projects')));
$$;

alter table public.projects enable row level security;
create policy "projects: read" on public.projects for select to authenticated
  using (public.my_kind() is not null and (status = 'approved' or owner_id = auth.uid() or public.can_run(club_id, 'projects')));
create policy "projects: members register" on public.projects for insert to authenticated
  with check (owner_id = auth.uid() and public.club_has(club_id, 'projects') and (public.is_member(club_id) or public.can_run(club_id, 'projects')));
create policy "projects: team or admin edits" on public.projects for update to authenticated
  using ((owner_id = auth.uid() and public.is_active_student()) or public.can_run(club_id, 'projects'))
  with check ((owner_id = auth.uid() and public.is_active_student()) or public.can_run(club_id, 'projects'));
create policy "projects: team or admin deletes" on public.projects for delete to authenticated
  using ((owner_id = auth.uid() and public.is_active_student()) or public.can_run(club_id, 'projects'));
revoke insert, update on public.projects from authenticated, anon;
grant insert (club_id, title, category, team, description, photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.projects to authenticated;
grant update (title, category, team, description, stage, status, admin_note, photo_path, photo_thumb_path, photo_width, photo_height, bytes) on public.projects to authenticated;

create table public.project_steps (
  id          bigint generated always as identity primary key,
  project_id  bigint not null references public.projects (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 2 and 120),
  done        boolean not null default false,
  position    int not null default 0
);
create index project_steps_idx on public.project_steps (project_id, position);
create table public.project_updates (
  id          bigint generated always as identity primary key,
  project_id  bigint not null references public.projects (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 3 and 600),
  created_at  timestamptz not null default now()
);
create index project_updates_idx on public.project_updates (project_id, created_at desc);
create or replace function public.limit_project_rows()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_table_name = 'project_steps' then
    if (select count(*) from public.project_steps where project_id = new.project_id) >= 20 then raise exception 'A project can have 20 steps.'; end if;
  else
    new.created_at := now();
    if (select count(*) from public.project_updates where project_id = new.project_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Daily limit: 5 progress notes a day.'; end if;
  end if;
  return new;
end $$;
create trigger project_steps_limit before insert on public.project_steps for each row execute function public.limit_project_rows();
create trigger project_updates_limit before insert on public.project_updates for each row execute function public.limit_project_rows();
alter table public.project_steps enable row level security;
alter table public.project_updates enable row level security;
create policy "steps: read" on public.project_steps for select to authenticated using (public.project_visible(project_id));
create policy "steps: add" on public.project_steps for insert to authenticated with check (public.project_open_to_me(project_id));
create policy "steps: tick" on public.project_steps for update to authenticated using (public.project_open_to_me(project_id)) with check (public.project_open_to_me(project_id));
create policy "steps: remove" on public.project_steps for delete to authenticated using (public.project_open_to_me(project_id));
revoke update on public.project_steps from authenticated, anon;
grant update (title, done, position) on public.project_steps to authenticated;
create policy "updates: read" on public.project_updates for select to authenticated using (public.project_visible(project_id));
create policy "updates: add" on public.project_updates for insert to authenticated with check (public.project_open_to_me(project_id));
create policy "updates: remove" on public.project_updates for delete to authenticated using (public.project_open_to_me(project_id));
revoke update on public.project_updates from authenticated, anon;

-- ---------------------------------------------------------------------
-- 2. Classes & competitions: the same system as Scholarships (poster,
--    Apply link, Save, reminders), under its own tab.
-- ---------------------------------------------------------------------
alter table public.scholarships add column kind text not null default 'scholarship'
  check (kind in ('scholarship', 'class', 'competition'));
create or replace function public.opp_feature(p_kind text)
returns text language sql immutable set search_path = public
as $$ select case when p_kind = 'scholarship' then 'scholarships' else 'opportunities' end; $$;
drop policy "scholarships: admin adds" on public.scholarships;
drop policy "scholarships: admin edits" on public.scholarships;
drop policy "scholarships: admin deletes" on public.scholarships;
create policy "scholarships: admin adds" on public.scholarships for insert to authenticated
  with check (public.can_run(club_id, public.opp_feature(kind)));
create policy "scholarships: admin edits" on public.scholarships for update to authenticated
  using (public.can_run(club_id, public.opp_feature(kind))) with check (public.can_run(club_id, public.opp_feature(kind)));
create policy "scholarships: admin deletes" on public.scholarships for delete to authenticated
  using (public.can_run(club_id, public.opp_feature(kind)));
grant update (kind) on public.scholarships to authenticated;

create or replace function public.scholarship_save_counts(cid bigint)
returns table (scholarship_id bigint, saves bigint)
language sql stable security definer set search_path = public
as $$
  select s.id, count(v.user_id) from public.scholarships s left join public.scholarship_saves v on v.scholarship_id = s.id
   where s.club_id = cid and public.can_run(cid, public.opp_feature(s.kind)) group by s.id;
$$;
create or replace function public.notify_scholarship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(public.club_member_ids(new.club_id), 'scholarship', 'New ' || new.kind || ': ' || left(new.title, 100),
    case when new.deadline is null then left(new.benefit, 140) else 'Apply by ' || to_char(new.deadline, 'FMDD Mon YYYY') end,
    public.club_link(new.club_id, public.opp_feature(new.kind)));
  return new;
end $$;
create or replace function public.scholarship_reminders()
returns int
language plpgsql security definer set search_path = public
as $$
declare r record; today date := public.school_today(); sent int := 0;
begin
  for r in
    select v.scholarship_id, v.user_id, s.title, s.club_id, s.kind, s.deadline - today as days_left,
           case when s.deadline - today <= 1 then '1' else '7' end as stage
      from public.scholarship_saves v join public.scholarships s on s.id = v.scholarship_id
     where s.deadline is not null and s.deadline - today between 0 and 7
       and not ((case when s.deadline - today <= 1 then '1' else '7' end) = any (v.reminded))
  loop
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'scholarship',
      case when r.days_left = 0 then 'Last day to apply: ' when r.days_left = 1 then 'Tomorrow is the last day: '
           else r.days_left || ' days left to apply: ' end || left(r.title, 90),
      'You saved this ' || r.kind || '.', public.club_link(r.club_id, public.opp_feature(r.kind))
      from public.profiles p where p.id = r.user_id and not p.is_disabled;
    update public.scholarship_saves set reminded = reminded || r.stage::text || case when r.stage = '1' then array['7'] else '{}'::text[] end
     where scholarship_id = r.scholarship_id and user_id = r.user_id;
    sent := sent + 1;
  end loop;
  return sent;
end $$;

-- ---------------------------------------------------------------------
-- 3. Weekly challenges: multiple choice or a short answer, marked by the
--    system. The answer lives in its own table and stays locked until
--    the challenge closes.
-- ---------------------------------------------------------------------
create table public.challenges (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  subject     text not null check (subject in ('maths', 'physics', 'chemistry', 'biology', 'ict', 'general')),
  title       text not null check (char_length(btrim(title)) between 3 and 100),
  question    text not null check (char_length(btrim(question)) between 5 and 1500),
  options     text[] not null default '{}' check (cardinality(options) in (0, 2, 3, 4, 5) and length(array_to_string(options, '')) <= 800),
  points      int not null default 1 check (points between 1 and 5),
  closes_at   timestamptz not null,
  created_at  timestamptz not null default now()
);
create index challenges_idx on public.challenges (club_id, closes_at desc);
create table public.challenge_keys (
  challenge_id  bigint primary key references public.challenges (id) on delete cascade,
  correct       int,
  accepted      text[] not null default '{}',
  solution      text not null default '' check (char_length(solution) <= 2000)
);
create table public.challenge_tries (
  challenge_id  bigint not null references public.challenges (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  choice        int,
  answer        text check (char_length(answer) <= 100),
  is_right      boolean not null,
  created_at    timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
alter table public.challenges enable row level security;
alter table public.challenge_keys enable row level security;
alter table public.challenge_tries enable row level security;
revoke all on public.challenges, public.challenge_keys, public.challenge_tries from authenticated, anon;

-- "12 cm", "12CM" and "12.0 cm" are the same answer.
create or replace function public.norm_answer(t text)
returns text language plpgsql immutable set search_path = public
as $$
declare s text := lower(regexp_replace(coalesce(t, ''), '[\s"''’]+', '', 'g'));
begin
  s := regexp_replace(s, '(\d),(\d{3})(?!\d)', '\1\2', 'g');
  s := regexp_replace(s, '(\.\d*?)0+(?!\d)', '\1', 'g');
  s := regexp_replace(s, '\.(?!\d)', '', 'g');
  return s;
end $$;

create or replace function public.challenge_save(cid bigint, chid bigint, p_subject text, p_title text, p_question text, p_options text[], p_points int,
  p_closes timestamptz, p_correct int, p_accepted text[], p_solution text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare the_id bigint := chid; acc text[]; opts text[] := coalesce(p_options, '{}');
begin
  if not public.can_run(cid, 'challenges') then raise exception 'Not allowed'; end if;
  acc := coalesce((select array_agg(btrim(a)) from unnest(p_accepted) a where btrim(a) <> ''), '{}');
  if cardinality(opts) = 0 and cardinality(acc) = 0 then raise exception 'Write the right answer.'; end if;
  if cardinality(opts) > 0 and (p_correct is null or p_correct < 0 or p_correct >= cardinality(opts)) then raise exception 'Mark the right answer.'; end if;
  if p_closes <= now() then raise exception 'The closing time must be in the future.'; end if;
  if the_id is null then
    insert into public.challenges (club_id, subject, title, question, options, points, closes_at)
      values (cid, p_subject, btrim(p_title), btrim(p_question), opts, p_points, p_closes) returning id into the_id;
    perform public.notify_users(public.club_member_ids(cid), 'challenge', 'New challenge: ' || left(btrim(p_title), 100), 'Can you solve it?', public.club_link(cid, 'challenges'));
  else
    if exists (select 1 from public.challenge_tries where challenge_id = the_id) then raise exception 'Students already answered this one. Delete it and make a new one instead.'; end if;
    update public.challenges set subject = p_subject, title = btrim(p_title), question = btrim(p_question), options = opts, points = p_points, closes_at = p_closes
      where id = the_id and club_id = cid;
    if not found then raise exception 'Not allowed'; end if;
  end if;
  insert into public.challenge_keys (challenge_id, correct, accepted, solution)
    values (the_id, case when cardinality(opts) > 0 then p_correct end, case when cardinality(opts) = 0 then acc else '{}' end, btrim(coalesce(p_solution, '')))
    on conflict (challenge_id) do update set correct = excluded.correct, accepted = excluded.accepted, solution = excluded.solution;
  return the_id;
end $$;
create or replace function public.challenge_delete(chid bigint)
returns void language sql security definer set search_path = public
as $$ delete from public.challenges c where c.id = chid and public.can_run(c.club_id, 'challenges'); $$;

create or replace function public.challenge_answer(chid bigint, p_choice int, p_answer text)
returns void
language plpgsql security definer set search_path = public
as $$
declare c public.challenges; k public.challenge_keys; ok boolean;
begin
  select * into c from public.challenges where id = chid;
  if c.id is null or not public.is_active_student() or not public.club_has(c.club_id, 'challenges') then raise exception 'Not allowed'; end if;
  if c.closes_at <= now() then raise exception 'This challenge is closed.'; end if;
  select * into k from public.challenge_keys where challenge_id = chid;
  if cardinality(c.options) > 0 then
    if p_choice is null or p_choice < 0 or p_choice >= cardinality(c.options) then raise exception 'Choose an answer.'; end if;
    ok := p_choice = k.correct;
  else
    if char_length(btrim(coalesce(p_answer, ''))) not between 1 and 100 then raise exception 'Write your answer.'; end if;
    ok := public.norm_answer(p_answer) in (select public.norm_answer(a) from unnest(k.accepted) a);
  end if;
  insert into public.challenge_tries (challenge_id, user_id, choice, answer, is_right)
    values (chid, auth.uid(), case when cardinality(c.options) > 0 then p_choice end, case when cardinality(c.options) = 0 then btrim(p_answer) end, ok);
exception when unique_violation then raise exception 'You already answered this one.';
end $$;

create or replace function public.challenges_feed(cid bigint)
returns table (id bigint, subject text, title text, question text, options text[], points int, closes_at timestamptz, created_at timestamptz, tries bigint,
               my_choice int, my_answer text, answered boolean, my_right boolean, correct int, accepted text[], solution text, right_count bigint)
language sql stable security definer set search_path = public
as $$
  select c.id, c.subject, c.title, c.question, c.options, c.points, c.closes_at, c.created_at,
         (select count(*) from public.challenge_tries t where t.challenge_id = c.id),
         m.choice, m.answer, m.user_id is not null,
         case when o.yes then m.is_right end, case when o.yes then k.correct end, case when o.yes then k.accepted end, case when o.yes then k.solution end,
         case when o.yes then (select count(*) from public.challenge_tries t where t.challenge_id = c.id and t.is_right) end
    from public.challenges c
    join public.challenge_keys k on k.challenge_id = c.id
    left join public.challenge_tries m on m.challenge_id = c.id and m.user_id = auth.uid()
    cross join lateral (select c.closes_at <= now() or coalesce(public.can_run(c.club_id, 'challenges'), false) as yes) o
   where c.club_id = cid and public.my_kind() is not null
   order by (c.closes_at > now()) desc, c.closes_at desc limit 60;
$$;
create or replace function public.challenge_leaderboard(cid bigint, since timestamptz default '-infinity')
returns table (full_name text, grade text, points bigint, solved bigint, mine boolean)
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(u.full_name, ''), u.username), u.grade, sum(c.points), count(*), u.id = auth.uid()
    from public.challenge_tries t join public.challenges c on c.id = t.challenge_id join public.profiles u on u.id = t.user_id
   where c.club_id = cid and t.is_right and c.closes_at <= now() and c.closes_at >= since and not u.is_disabled and public.my_kind() is not null
   group by u.id order by 3 desc, 4 desc, min(t.created_at) limit 10;
$$;

-- ---------------------------------------------------------------------
-- 4. The lab: equipment, builds ("what can we make with what we have?")
--    and requests to borrow.
-- ---------------------------------------------------------------------
create table public.lab_items (
  id          bigint generated always as identity primary key,
  club_id     bigint not null references public.clubs (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  category    text not null default '' check (char_length(category) <= 40),
  total       int not null check (total between 0 and 10000),
  note        text not null default '' check (char_length(note) <= 200),
  created_at  timestamptz not null default now()
);
create unique index lab_items_name_idx on public.lab_items (club_id, lower(btrim(name)));
create table public.lab_requests (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  item_id      bigint not null references public.lab_items (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  qty          int not null check (qty between 1 and 10000),
  need_on      date not null,
  back_on      date not null check (back_on >= need_on),
  reason       text not null check (char_length(btrim(reason)) between 3 and 300),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'returned', 'cancelled')),
  admin_note   text not null default '' check (char_length(admin_note) <= 300),
  created_at   timestamptz not null default now()
);
create index lab_requests_idx on public.lab_requests (club_id, status, need_on);
create table public.lab_builds (
  id           bigint generated always as identity primary key,
  club_id      bigint not null references public.clubs (id) on delete cascade,
  author_id    uuid references public.profiles (id) on delete set null,
  title        text not null check (char_length(btrim(title)) between 3 and 100),
  description  text not null default '' check (char_length(description) <= 1000),
  status       text not null default 'pending' check (status in ('pending', 'approved')),
  created_at   timestamptz not null default now()
);
create table public.lab_build_parts (
  id         bigint generated always as identity primary key,
  build_id   bigint not null references public.lab_builds (id) on delete cascade,
  item_id    bigint references public.lab_items (id) on delete set null,
  name       text not null check (char_length(btrim(name)) between 2 and 80),
  qty        int not null check (qty between 1 and 1000)
);
create index lab_parts_idx on public.lab_build_parts (build_id);
alter table public.lab_items enable row level security;
alter table public.lab_requests enable row level security;
alter table public.lab_builds enable row level security;
alter table public.lab_build_parts enable row level security;
create policy "lab items: everyone reads" on public.lab_items for select to authenticated using (public.my_kind() is not null);
create policy "lab items: admin adds" on public.lab_items for insert to authenticated with check (public.can_run(club_id, 'lab'));
create policy "lab items: admin edits" on public.lab_items for update to authenticated using (public.can_run(club_id, 'lab')) with check (public.can_run(club_id, 'lab'));
create policy "lab items: admin deletes" on public.lab_items for delete to authenticated using (public.can_run(club_id, 'lab'));
revoke update on public.lab_items from authenticated, anon;
grant update (name, category, total, note) on public.lab_items to authenticated;
revoke all on public.lab_requests, public.lab_builds, public.lab_build_parts from authenticated, anon;

-- The most of an item that is out on any one day between two dates.
create or replace function public.lab_out(iid bigint, p_from date, p_to date, skip_request bigint default null)
returns int
language sql stable security definer set search_path = public
as $$
  select coalesce(max(d.n), 0)::int from (
    select (select coalesce(sum(r.qty), 0) from public.lab_requests r
             where r.item_id = iid and r.status = 'approved' and r.id is distinct from skip_request
               -- something not given back yet is still out, even after its return date
               and day >= r.need_on and (day <= r.back_on or r.back_on < public.school_today())) as n
      from generate_series(p_from, least(p_to, p_from + 60), interval '1 day') g(ts), lateral (select g.ts::date as day) x
  ) d;
$$;
revoke execute on function public.lab_out(bigint, date, date, bigint) from public, anon, authenticated;

create or replace function public.lab_stock(cid bigint)
returns table (id bigint, name text, category text, total int, free int, note text)
language sql stable security definer set search_path = public
as $$
  select i.id, i.name, i.category, i.total, greatest(0, i.total - public.lab_out(i.id, public.school_today(), public.school_today())), i.note
    from public.lab_items i where i.club_id = cid and public.my_kind() is not null order by i.category, i.name;
$$;

create or replace function public.lab_request(iid bigint, p_qty int, p_from date, p_to date, p_reason text)
returns void
language plpgsql security definer set search_path = public
as $$
declare i public.lab_items; today date := public.school_today();
begin
  select * into i from public.lab_items where id = iid;
  if i.id is null or not public.club_has(i.club_id, 'lab') or not public.is_member(i.club_id) then raise exception 'Only members of this club can borrow equipment.'; end if;
  if p_from < today or p_from > today + 60 or p_to < p_from or p_to > p_from + 30 then raise exception 'Choose dates in the next 60 days, for 30 days at most.'; end if;
  if p_qty < 1 or p_qty > i.total then raise exception 'The lab has % of these.', i.total; end if;
  if (select count(*) from public.lab_requests where user_id = auth.uid() and created_at > now() - interval '1 day') >= 5 then raise exception 'Daily limit: 5 requests a day.'; end if;
  insert into public.lab_requests (club_id, item_id, user_id, qty, need_on, back_on, reason) values (i.club_id, iid, auth.uid(), p_qty, p_from, p_to, btrim(p_reason));
  perform public.notify_users(public.club_admin_ids(i.club_id, 'lab'), 'lab', 'Equipment request: ' || p_qty || ' × ' || i.name, left(btrim(p_reason), 140), 'club-admin.html#lab-admin');
end $$;
create or replace function public.my_lab_requests(cid bigint)
returns table (id bigint, item text, qty int, need_on date, back_on date, reason text, status text, admin_note text)
language sql stable security definer set search_path = public
as $$
  select r.id, i.name, r.qty, r.need_on, r.back_on, r.reason, r.status, r.admin_note
    from public.lab_requests r join public.lab_items i on i.id = r.item_id
   where r.club_id = cid and r.user_id = auth.uid() order by r.created_at desc limit 20;
$$;
create or replace function public.lab_requests_admin(cid bigint)
returns table (id bigint, item text, qty int, need_on date, back_on date, reason text, status text, admin_note text, who text, grade text, created_at timestamptz, free int, late boolean)
language sql stable security definer set search_path = public
as $$
  select r.id, i.name, r.qty, r.need_on, r.back_on, r.reason, r.status, r.admin_note, coalesce(nullif(u.full_name, ''), u.username), u.grade, r.created_at,
         greatest(0, i.total - public.lab_out(i.id, r.need_on, r.back_on, r.id)), r.status = 'approved' and r.back_on < public.school_today()
    from public.lab_requests r join public.lab_items i on i.id = r.item_id join public.profiles u on u.id = r.user_id
   where r.club_id = cid and public.can_run(cid, 'lab')
   order by (r.status = 'pending') desc, (r.status = 'approved') desc, r.need_on limit 200;
$$;
create or replace function public.lab_decide(rid bigint, p_status text, p_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare r public.lab_requests; i public.lab_items;
begin
  select * into r from public.lab_requests where id = rid;
  if r.id is null or not public.can_run(r.club_id, 'lab') then raise exception 'Not allowed'; end if;
  select * into i from public.lab_items where id = r.item_id for update;   -- one decision at a time per item
  select * into r from public.lab_requests where id = rid;
  if not ((r.status = 'pending' and p_status in ('approved', 'declined')) or (r.status = 'approved' and p_status = 'returned')) then
    raise exception 'This request was already handled.'; end if;
  if p_status = 'approved' and i.total - public.lab_out(i.id, r.need_on, r.back_on, r.id) < r.qty then
    raise exception 'Not enough free on those days.'; end if;
  update public.lab_requests set status = p_status, admin_note = btrim(coalesce(p_note, '')) where id = rid;
  if p_status <> 'returned' then
    perform public.notify_users(array[r.user_id], 'lab', case p_status when 'approved' then 'You can borrow: ' else 'Request declined: ' end || r.qty || ' × ' || i.name,
      left(coalesce(p_note, ''), 200), public.club_link(r.club_id, 'lab'));
  end if;
end $$;
create or replace function public.lab_cancel(rid bigint)
returns void language sql security definer set search_path = public
as $$ update public.lab_requests set status = 'cancelled' where id = rid and user_id = auth.uid() and status = 'pending'; $$;

-- Builds. Parts come as [{ "item_id": 3, "qty": 2 }, { "name": "Propeller", "qty": 4 }].
create or replace function public.lab_build_save(cid bigint, p_title text, p_description text, p_parts jsonb)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare bid bigint; part jsonb; is_admin boolean := coalesce(public.can_run(cid, 'lab'), false); it public.lab_items;
begin
  if not public.club_has(cid, 'lab') or not (is_admin or public.is_member(cid)) then raise exception 'Only members of this club can suggest a build.'; end if;
  if jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) not between 1 and 25 then raise exception 'Add 1 to 25 parts.'; end if;
  if not is_admin and (select count(*) from public.lab_builds where author_id = auth.uid() and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Daily limit: 3 builds a day.'; end if;
  insert into public.lab_builds (club_id, author_id, title, description, status)
    values (cid, auth.uid(), btrim(p_title), btrim(coalesce(p_description, '')), case when is_admin then 'approved' else 'pending' end) returning id into bid;
  for part in select * from jsonb_array_elements(p_parts) loop
    it := null;
    if part ->> 'item_id' is not null then
      select * into it from public.lab_items where id = (part ->> 'item_id')::bigint and club_id = cid;
      if it.id is null then raise exception 'That part is not in the lab list.'; end if;
    end if;
    insert into public.lab_build_parts (build_id, item_id, name, qty) values (bid, it.id, coalesce(it.name, btrim(part ->> 'name')), coalesce((part ->> 'qty')::int, 1));
  end loop;
  if not is_admin then
    perform public.notify_users(public.club_admin_ids(cid, 'lab'), 'lab', 'Build idea to check: ' || left(btrim(p_title), 100), '', 'club-admin.html#lab-admin');
  end if;
  return bid;
end $$;
create or replace function public.lab_builds_feed(cid bigint)
returns table (id bigint, title text, description text, status text, author text, mine boolean, parts jsonb)
language sql stable security definer set search_path = public
as $$
  select b.id, b.title, b.description, b.status, coalesce(nullif(u.full_name, ''), u.username), b.author_id is not distinct from auth.uid(),
         (select jsonb_agg(jsonb_build_object('name', coalesce(i.name, p.name), 'qty', p.qty, 'have',
                   case when i.id is null then 0 else least(p.qty, greatest(0, i.total - public.lab_out(i.id, public.school_today(), public.school_today()))) end) order by p.id)
            from public.lab_build_parts p left join public.lab_items i on i.id = p.item_id where p.build_id = b.id)
    from public.lab_builds b left join public.profiles u on u.id = b.author_id
   where b.club_id = cid and public.my_kind() is not null and (b.status = 'approved' or b.author_id = auth.uid() or public.can_run(cid, 'lab'))
   order by (b.status = 'pending') desc, b.created_at desc;
$$;
create or replace function public.lab_build_decide(bid bigint, p_ok boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare b public.lab_builds;
begin
  select * into b from public.lab_builds where id = bid;
  if b.id is null or not (public.can_run(b.club_id, 'lab') or (b.author_id = auth.uid() and not p_ok and public.my_kind() is not null)) then raise exception 'Not allowed'; end if;
  if p_ok then
    update public.lab_builds set status = 'approved' where id = bid;
    if b.status = 'pending' then
      perform public.notify_users(public.club_member_ids(b.club_id), 'lab', 'New build idea: ' || left(b.title, 100), 'See which parts we have and which are missing.', public.club_link(b.club_id, 'lab'));
    end if;
  else delete from public.lab_builds where id = bid; end if;
end $$;

-- ---------------------------------------------------------------------
-- 5. Photo limit and storage now include student posts and projects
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
    + (select count(*) from public.club_posts where author_id = uid and photo_path is not null and created_at >= public.week_start())
    + (select count(*) from public.projects where author_id = uid and photo_path is not null and photo_at >= public.week_start())
  )::int;
$$;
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
       + coalesce((select sum(bytes) from public.scholarships where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.club_posts where club_id = cid), 0)
       + coalesce((select sum(bytes) from public.projects where club_id = cid), 0);
$$;
-- (Trigger names sort after projects_prepare, which fills in author_id first.)
create trigger projects_weekly_limit before insert or update of photo_path on public.projects
  for each row execute function public.enforce_weekly_images();
create trigger projects_storage_limit before insert or update of bytes on public.projects
  for each row execute function public.check_club_storage();

update public.clubs set features = (
  select array_agg(distinct f) from unnest(features || array['projects', 'ideas', 'opportunities', 'challenges', 'lab']) as f)
 where slug = 'science-innovation';

revoke execute on all functions in schema public from public, anon;
