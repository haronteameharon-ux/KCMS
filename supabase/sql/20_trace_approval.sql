-- =====================================================================
-- KCMS 20: Trace it reports are checked first. The campus admin approves a
-- report before anyone else can see it or say Me too. "Something else" is
-- gone: a student types the problem in their own words.
-- Run it once, after 19_adjustments.sql.
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

alter table public.traces drop constraint traces_status_check;
alter table public.traces add constraint traces_status_check check (status in ('pending', 'open', 'fixed', 'rejected'));
alter table public.traces alter column status set default 'pending';
alter table public.traces add column problem text not null default '' check (char_length(problem) <= 60);          -- typed, when none of the kinds fits
alter table public.traces add column admin_note text not null default '' check (char_length(admin_note) <= 200);   -- why it was not approved
grant update (admin_note) on public.traces to authenticated;

create or replace function public.trace_title(p_tag text, p_problem text)
returns text
language sql immutable
as $$ select case when p_tag = 'other' then '✏️ ' || coalesce(nullif(p_problem, ''), 'Other problem') else public.trace_label(p_tag) end; $$;

create or replace function public.prepare_trace()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := auth.uid();
    new.created_at := now();
    new.status := case when public.can_run(new.club_id, 'trace') then 'open' else 'pending' end;
    -- The 7 days start when it is approved; until then it waits, 30 days at most.
    new.expires_at := now() + case new.status when 'open' then interval '7 days' else interval '30 days' end;
    new.fixed_at := null; new.fixed_by := null; new.admin_note := '';
    new.description := btrim(new.description);
    new.problem := case when new.tag = 'other' then regexp_replace(btrim(new.problem), '\s+', ' ', 'g') else '' end;
    if new.tag = 'other' and char_length(new.problem) < 3 then raise exception 'Choose the problem, or type it in a few words.'; end if;
    if (select count(*) from public.traces where author_id = new.author_id and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Daily limit: you can add 5 tags a day.';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'pending' then raise exception 'This report was already checked.'; end if;
    if new.status = 'fixed' then new.fixed_at := now(); new.fixed_by := auth.uid();
    else new.fixed_at := null; new.fixed_by := null; end if;
    if old.status in ('pending', 'rejected') then new.expires_at := now() + interval '7 days'; end if;
    new.admin_note := case when new.status = 'rejected' then btrim(new.admin_note) else '' end;
  end if;
  return new;
end $$;

create or replace function public.notify_trace()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare what text := public.trace_title(new.tag, new.problem); link text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      perform public.notify_users(public.club_admin_ids(new.club_id, 'trace'), 'trace', 'Report to check: ' || what,
        case when new.near = '' then '' else new.near || ': ' end || new.description, 'club-admin.html#trace-admin');
    end if;
    return new;
  end if;
  link := public.club_link(new.club_id, 'trace');
  if new.status = 'fixed' and old.status <> 'fixed' then
    perform public.notify_users(array[new.author_id], 'trace_fixed', 'Fixed: ' || what, new.description, link);
  elsif new.status = 'open' and old.status in ('pending', 'rejected') then
    perform public.notify_users(array[new.author_id], 'trace', 'Your report is approved: ' || what, 'Everyone can see it now and say Me too.', link);
  elsif new.status = 'rejected' and old.status <> 'rejected' then
    perform public.notify_users(array[new.author_id], 'trace', 'Report not approved: ' || what, new.admin_note, link);
  end if;
  return new;
end $$;

create or replace function public.can_metoo(tid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.traces t
                  where t.id = tid and t.status = 'open' and t.expires_at > now() and t.author_id <> auth.uid() and not public.is_banned(t.club_id));
$$;
create or replace function public.can_fixit_metoo(rid bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.fixit_reports r where r.id = rid and r.status <> 'fixed' and r.author_id <> auth.uid() and not public.is_banned(r.club_id));
$$;

-- Others see approved reports only; the sender also sees the waiting,
-- fixed and not approved ones; the admin sees everything.
drop function public.list_traces(bigint);
create function public.list_traces(cid bigint)
returns table (
  id bigint, tag text, problem text, description text, near text, x real, z real, status text, admin_note text,
  created_at timestamptz, expires_at timestamptz, me_too int, i_me_too boolean, mine boolean,
  reporter text, reporter_grade text
)
language plpgsql security definer set search_path = public
as $$
declare is_admin boolean := public.can_run(cid, 'trace');
begin
  if public.my_kind() is null or public.is_banned(cid) then return; end if;
  delete from public.traces t where t.club_id = cid and t.expires_at < now();
  return query
    select t.id, t.tag, t.problem, t.description, t.near, t.x, t.z, t.status, t.admin_note, t.created_at, t.expires_at,
           (select count(*) from public.trace_metoo m where m.trace_id = t.id)::int,
           exists (select 1 from public.trace_metoo m where m.trace_id = t.id and m.user_id = auth.uid()),
           t.author_id = auth.uid(),
           case when is_admin then coalesce(nullif(p.full_name, ''), p.username) end,
           case when is_admin then p.grade end
      from public.traces t
      left join public.profiles p on p.id = t.author_id
     where t.club_id = cid and (t.status = 'open' or is_admin or t.author_id = auth.uid())
     order by t.created_at desc;
end $$;

update public.faq_items set answer = 'Open Trace it in the menu. Tap the place on the 3D map, describe it in your own words, choose the problem or type it, and press Send. The Health & Campus Club checks it first. When it is approved everyone can see it and say Me too, and you are told when it is fixed. Other students don''t see your name.'
 where question like 'How do I report trash%';

revoke execute on all functions in schema public from public, anon;
