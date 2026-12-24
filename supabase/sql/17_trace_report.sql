-- =====================================================================
-- KCMS 17: Trace it gets "No recycle bin", its messages say "report",
--          and every admin login of a club can add events
-- Run after 16_live.sql. Safe to run more than once.
-- =====================================================================
-- The same as in 01_base.sql, for databases made before these lines were there.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

alter table public.traces drop constraint if exists traces_tag_check;
alter table public.traces add constraint traces_tag_check
  check (tag in ('trash', 'bin', 'soap', 'water', 'toilet', 'leak', 'light', 'furniture', 'insects', 'unsafe', 'other'));

create or replace function public.trace_label(p_tag text)
returns text
language sql immutable
as $$
  select case p_tag
    when 'trash' then '🗑️ Trash here' when 'bin' then '♻️ No recycle bin' when 'soap' then '🧼 No soap' when 'water' then '🚰 No water / broken tap'
    when 'toilet' then '🚽 Dirty toilet' when 'leak' then '💧 Leak or standing water' when 'light' then '💡 Broken light'
    when 'furniture' then '🪑 Broken desk or chair' when 'insects' then '🦟 Insects' when 'unsafe' then '⚠️ Unsafe spot'
    else '✏️ Something else' end;
$$;

-- The admin's message names the place, so it can be read without the map.
create or replace function public.notify_trace()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_users(public.club_admin_ids(new.club_id, 'trace'), 'trace',
      'New report: ' || public.trace_label(new.tag), case when new.near = '' then '' else new.near || ': ' end || new.description, 'club-admin.html#trace-admin');
  elsif old.status = 'open' and new.status = 'fixed' then
    perform public.notify_users(array[new.author_id], 'trace_fixed', 'Fixed: ' || public.trace_label(new.tag),
      new.description, public.club_link(new.club_id, 'trace'));
  end if;
  return new;
end $$;

-- One answer for the Help page.
insert into public.faq_items (topic, question, answer, position)
select 'clubs', 'How do I report trash, no recycle bin, no soap or something broken?',
       'Open Trace it in the menu. Tap the place on the 3D map, describe it in your own words, choose the problem and press Send. The Health & Campus Club sees it, and you are told when it is fixed. Other students don''t see your name.', 6
 where not exists (select 1 from public.faq_items where question like 'How do I report trash%');

-- Events belong to the whole club, like announcements: every admin login of the
-- club can add them, also a login that runs only some parts.
create or replace function public.can_run(cid bigint, feature text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select cid = public.my_club() and (feature = 'events' or public.my_manages(feature)) and public.club_has(cid, feature);
$$;
