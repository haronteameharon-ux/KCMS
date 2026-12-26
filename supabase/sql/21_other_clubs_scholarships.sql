-- =====================================================================
-- KCMS 21: the page "Other clubs" (smaller clubs that work like the main
-- ones), the page "Scholarships" for the whole school, and Fix-it reports
-- that the campus admin approves first.
-- Run it once, after 20_trace_approval.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Other clubs. The only difference from a main club is the page it is on.
-- ---------------------------------------------------------------------
alter table public.clubs add column is_other boolean not null default false;
create or replace function public.keep_club_page()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if auth.uid() is not null and new.is_other is distinct from old.is_other then raise exception 'A club stays on the page it was made for.'; end if;
  return new;
end $$;
create trigger clubs_keep_page before update of is_other on public.clubs for each row execute function public.keep_club_page();

-- ---------------------------------------------------------------------
-- 2. Scholarships for the school.
--    place    'club' = only on the club's own page (Girls Club, and the
--             classes of Science), 'page' = on the Scholarships page,
--             'both' = on both
--    audience 'all', or only the 'members' of the club
--    club_id  empty = posted by the school admin for the whole school
-- ---------------------------------------------------------------------
alter table public.scholarships alter column club_id drop not null;
alter table public.scholarships
  add column place text not null default 'club' check (place in ('club', 'page', 'both')),
  add column audience text not null default 'all' check (audience in ('all', 'members')),
  add constraint scholarships_club_label check (club_id is not null or (place = 'page' and audience = 'all')),
  add constraint scholarships_place_kind check (place = 'club' or kind = 'scholarship');
create index scholarships_page_idx on public.scholarships (deadline) where place <> 'club';
grant update (club_id, place, audience) on public.scholarships to authenticated;

create or replace function public.scholarship_visible(cid bigint, p_audience text)
returns boolean
language sql stable security definer set search_path = public
as $$ select public.my_kind() is not null and (p_audience = 'all' or public.is_school_admin() or cid = public.my_club() or public.is_member(cid)); $$;
-- Any login of a club may post on the Scholarships page for its own club; the school admin for any club.
create or replace function public.may_post_scholarship(cid bigint, p_place text, p_kind text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(case
    when public.is_school_admin() then p_place <> 'club' and p_kind = 'scholarship'
    when p_place = 'page' then p_kind = 'scholarship' and cid = public.my_club()
    else public.can_run(cid, public.opp_feature(p_kind)) end, false);
$$;
drop policy "scholarships: everyone reads" on public.scholarships;
drop policy "scholarships: admin adds" on public.scholarships;
drop policy "scholarships: admin edits" on public.scholarships;
drop policy "scholarships: admin deletes" on public.scholarships;
create policy "scholarships: read" on public.scholarships for select to authenticated using (public.scholarship_visible(club_id, audience));
create policy "scholarships: admins add" on public.scholarships for insert to authenticated with check (public.may_post_scholarship(club_id, place, kind));
create policy "scholarships: admins edit" on public.scholarships for update to authenticated
  using (public.may_post_scholarship(club_id, place, kind)) with check (public.may_post_scholarship(club_id, place, kind));
create policy "scholarships: admins delete" on public.scholarships for delete to authenticated using (public.may_post_scholarship(club_id, place, kind));

-- A student can save what they can see. (A ban closes a club's own page, not the school's.)
drop policy "saves: not while banned" on public.scholarship_saves;
create policy "saves: only what I can see" on public.scholarship_saves as restrictive for insert to authenticated
  with check (exists (select 1 from public.scholarships s where s.id = scholarship_id and (s.place <> 'club' or not public.is_banned(s.club_id))));

create or replace function public.scholarship_save_counts(cid bigint)
returns table (scholarship_id bigint, saves bigint)
language sql stable security definer set search_path = public
as $$
  select s.id, count(v.user_id) from public.scholarships s left join public.scholarship_saves v on v.scholarship_id = s.id
   where (cid is null or s.club_id = cid) and public.may_post_scholarship(s.club_id, s.place, s.kind) group by s.id;
$$;
create or replace function public.scholarship_link(sid bigint, cid bigint, p_kind text, p_place text)
returns text
language sql stable security definer set search_path = public
as $$ select case when p_place = 'club' then public.club_link(cid, public.opp_feature(p_kind)) else 'scholarships.html?s=' || sid end; $$;

create or replace function public.notify_scholarship()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.notify_users(
    case when new.place = 'club' or new.audience = 'members' then public.club_member_ids(new.club_id)
         else (select coalesce(array_agg(id), '{}') from public.profiles where kind = 'student' and not is_disabled) end,
    'scholarship', 'New ' || new.kind || ': ' || left(new.title, 100),
    case when new.deadline is null then left(new.benefit, 140) else 'Apply by ' || to_char(new.deadline, 'FMDD Mon YYYY') end,
    public.scholarship_link(new.id, new.club_id, new.kind, new.place));
  return new;
end $$;
create or replace function public.scholarship_reminders()
returns int
language plpgsql security definer set search_path = public
as $$
declare r record; today date := public.school_today(); sent int := 0;
begin
  for r in
    select v.scholarship_id, v.user_id, s.title, s.club_id, s.kind, s.place, s.deadline - today as days_left,
           case when s.deadline - today <= 1 then '1' else '7' end as stage
      from public.scholarship_saves v join public.scholarships s on s.id = v.scholarship_id
     where s.deadline is not null and s.deadline - today between 0 and 7
       and (s.audience = 'all' or exists (select 1 from public.memberships m where m.club_id = s.club_id and m.user_id = v.user_id and m.status = 'approved'))
       and not ((case when s.deadline - today <= 1 then '1' else '7' end) = any (v.reminded))
  loop
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'scholarship',
      case when r.days_left = 0 then 'Last day to apply: ' when r.days_left = 1 then 'Tomorrow is the last day: '
           else r.days_left || ' days left to apply: ' end || left(r.title, 90),
      'You saved this ' || r.kind || '.', public.scholarship_link(r.scholarship_id, r.club_id, r.kind, r.place)
      from public.profiles p where p.id = r.user_id and not p.is_disabled;
    update public.scholarship_saves set reminded = reminded || r.stage::text || case when r.stage = '1' then array['7'] else '{}'::text[] end
     where scholarship_id = r.scholarship_id and user_id = r.user_id;
    sent := sent + 1;
  end loop;
  return sent;
end $$;

-- The calendar and the search show only what this person may see. A post of
-- the Scholarships page has the tab 'page' and may have no club.
do $$
declare d text; e text;
begin
  d := pg_get_functiondef('public.school_calendar(date,date)'::regprocedure);
  e := replace(d, 's.club_id, public.opp_feature(s.kind), s.id,', 's.club_id, case when s.place = ''club'' then public.opp_feature(s.kind) else ''page'' end, s.id,');
  e := replace(e, 'from public.scholarships s, tz where s.deadline between', 'from public.scholarships s, tz where public.scholarship_visible(s.club_id, s.audience) and s.deadline between');
  e := replace(e, 'c.id, c.slug, c.name, c.color, x.tab', 'c.id, coalesce(c.slug, ''''), coalesce(c.name, ''School''), coalesce(c.color, ''#5a3022''), x.tab');
  e := replace(e, 'from x join public.clubs c on c.id = x.club_id', 'from x left join public.clubs c on c.id = x.club_id');
  e := replace(e, 'where c.is_active and public.my_kind() is not null', 'where coalesce(c.is_active, true) and public.my_kind() is not null');
  e := replace(e, 'and (case when x.tab = ''matches''', 'and (x.tab = ''page'' or (case when x.tab = ''matches''');
  e := replace(e, 'else x.tab end) = any (c.features)', 'else x.tab end) = any (c.features))');
  if e not like '%scholarship_visible%' or e not like '%left join public.clubs%' or e not like '%else ''page'' end, s.id%' or e not like '%x.tab = ''page''%any (c.features))%'
     or e not like '%''School''%' or e not like '%coalesce(c.is_active%' then raise exception 'school_calendar was not changed as planned'; end if;
  execute e;
  d := pg_get_functiondef('public.school_search(text)'::regprocedure);
  e := replace(d, 'where s.title ilike w.p or s.provider ilike w.p order by s.created_at desc limit 5)',
    'where s.place = ''club'' and (s.title ilike w.p or s.provider ilike w.p) order by s.created_at desc limit 5)
    union all
    (select ''Scholarship'', s.title, coalesce(c.name, ''School''), ''scholarships.html?s='' || s.id from public.scholarships s left join public.clubs c on c.id = s.club_id, w where s.place <> ''club'' and public.scholarship_visible(s.club_id, s.audience) and (s.title ilike w.p or s.provider ilike w.p) order by s.created_at desc limit 5)');
  if e = d then raise exception 'school_search was not changed as planned'; end if;
  execute e;
end $$;

-- The school admin's posters sit in their own folder, and a poster goes when the school admin deletes a club's post.
create policy "media files: school admin adds" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = 'school' and public.is_school_admin());
create policy "media files: school admin sees" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_school_admin() and ((storage.foldername(name))[1] = 'school' or (storage.foldername(name))[3] like 'scholarship-%'));
create policy "media files: school admin deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_school_admin() and ((storage.foldername(name))[1] = 'school' or (storage.foldername(name))[3] like 'scholarship-%'));

-- ---------------------------------------------------------------------
-- 3. Fix-it board: a report is checked before others see it.
-- ---------------------------------------------------------------------
alter table public.fixit_reports drop constraint fixit_reports_status_check;
alter table public.fixit_reports add constraint fixit_reports_status_check check (status in ('pending', 'new', 'seen', 'fixing', 'fixed', 'rejected'));
alter table public.fixit_reports alter column status set default 'pending';
alter table public.fixit_reports add column admin_note text not null default '' check (char_length(admin_note) <= 200);
grant update (admin_note) on public.fixit_reports to authenticated;

create or replace function public.prepare_fixit()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.status := case when public.can_run(new.club_id, 'fixit') then 'new' else 'pending' end;
    new.created_at := now(); new.updated_at := now();
    new.fixed_at := null; new.updated_by := null; new.admin_note := '';
    new.place := btrim(new.place); new.description := btrim(new.description);
    if (select count(*) from public.fixit_reports where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Daily limit: you can send 5 reports a day.';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'pending' then raise exception 'This report was already checked.'; end if;
    new.updated_at := now(); new.updated_by := auth.uid();
    new.fixed_at := case when new.status = 'fixed' then now() else null end;
    new.admin_note := case when new.status = 'rejected' then btrim(new.admin_note) else '' end;
  end if;
  return new;
end $$;
create or replace function public.notify_fixit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare link text := public.club_link(new.club_id, 'fixit');
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      perform public.notify_users(public.club_admin_ids(new.club_id, 'fixit'), 'fixit', 'Fix-it report to check: ' || new.place, new.description, 'club-admin.html#fixit-admin');
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'fixed' then
      perform public.notify_users(
        array[new.author_id] || coalesce((select array_agg(user_id) from public.fixit_metoo where report_id = new.id), '{}'),
        'fixit', 'Fixed: ' || new.place, new.description, link);
    elsif new.status = 'new' and old.status in ('pending', 'rejected') then
      perform public.notify_users(array[new.author_id], 'fixit', 'Your report is approved: ' || new.place, 'Everyone can see it now and say Me too.', link);
    elsif new.status = 'rejected' then
      perform public.notify_users(array[new.author_id], 'fixit', 'Report not approved: ' || new.place, new.admin_note, link);
    elsif new.status in ('seen', 'fixing') then
      perform public.notify_users(array[new.author_id], 'fixit',
        case new.status when 'seen' then 'Your report was seen: ' else 'Being fixed: ' end || new.place, new.description, link);
    end if;
  end if;
  return new;
end $$;
drop policy "fixit: author withdraws new report or admin deletes" on public.fixit_reports;
create policy "fixit: author withdraws or admin deletes" on public.fixit_reports for delete to authenticated
  using ((author_id = auth.uid() and status in ('pending', 'new', 'rejected')) or public.can_run(club_id, 'fixit'));
create or replace function public.can_fixit_metoo(rid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.fixit_reports r where r.id = rid and r.status in ('new', 'seen', 'fixing') and r.author_id <> auth.uid() and not public.is_banned(r.club_id));
$$;
drop function public.list_fixit(bigint);
create function public.list_fixit(cid bigint)
returns table (
  id bigint, place text, description text, status text, admin_note text, created_at timestamptz, updated_at timestamptz,
  fixed_at timestamptz, me_too int, i_me_too boolean, mine boolean, reporter text, reporter_grade text, photos jsonb
)
language plpgsql stable security definer set search_path = public
as $$
declare is_admin boolean := public.can_run(cid, 'fixit');
begin
  if public.my_kind() is null or public.is_banned(cid) then return; end if;
  return query
    select r.id, r.place, r.description, r.status, r.admin_note, r.created_at, r.updated_at, r.fixed_at,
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
     where r.club_id = cid and (r.status not in ('pending', 'rejected') or is_admin or r.author_id = auth.uid())
       and (r.status not in ('fixed', 'rejected') or coalesce(r.fixed_at, r.updated_at) > now() - interval '30 days')
     order by r.created_at desc;
end $$;
create or replace function public.fixit_expired(cid bigint)
returns table (report_id bigint, paths text[])
language sql stable security definer set search_path = public
as $$
  select r.id, coalesce(array_agg(f.photo_path) filter (where f.id is not null), '{}')
              || coalesce(array_agg(f.photo_thumb_path) filter (where f.id is not null), '{}')
    from public.fixit_reports r
    left join public.fixit_photos f on f.report_id = r.id
   where r.club_id = cid and public.can_run(cid, 'fixit') and r.status in ('fixed', 'rejected') and coalesce(r.fixed_at, r.updated_at) <= now() - interval '30 days'
   group by r.id;
$$;
do $$
declare d text := pg_get_functiondef('public.club_pulse(bigint)'::regprocedure); e text;
begin
  e := replace(d, 'from public.fixit_reports where club_id = cid and status = ''new''', 'from public.fixit_reports where club_id = cid and status = ''pending''');
  if e = d then raise exception 'club_pulse was not changed as planned'; end if;
  execute e;
end $$;

insert into public.faq_items (topic, question, answer, position)
select v.t, v.q, v.a, v.p from (values
  ('clubs', 'What is the Other clubs page?', 'More clubs at Kallamino, next to the main ones. They work the same way: open one, press Join this club, and you get its announcements and events.', 7),
  ('clubs', 'Where do I find scholarships?', 'Open Scholarships in the menu. Each one says which club posted it. Press Save to get a reminder 7 days and 1 day before the last day. Never pay anyone to apply.', 8),
  ('admin', 'How do I post a scholarship?', 'Open Scholarships in the menu and press New scholarship. Choose the club, who can see it (everyone or only the members), and add the poster and the details.', 3)) v (t, q, a, p)
 where not exists (select 1 from public.faq_items f where f.question = v.q);

revoke execute on all functions in schema public from public, anon;
