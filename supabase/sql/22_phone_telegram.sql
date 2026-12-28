-- =====================================================================
-- KCMS 22: every notification also goes to the phone, in two ways: the
-- pop-up of the app, and a message from the school's Telegram bot.
-- Run it once, after 21_other_clubs_scholarships.sql.
--
-- How it works: a new row in notifications puts one row in delivery_queue
-- for each phone and each Telegram chat of that person. The database then
-- wakes the server function "notify", which sends what is in the queue.
-- Nothing works until the school admin presses "Switch on" (see README).
-- =====================================================================
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- pg_net lets the database call the server function.
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net is not available here.'; end $$;

-- ---------------------------------------------------------------------
-- 1. Tables. The website can't read any of them: only the functions
--    below and the server function can.
-- ---------------------------------------------------------------------
create table public.delivery_settings (
  id            int primary key default 1 check (id = 1),
  function_url  text not null default '' check (function_url = '' or function_url ~ '^https?://'),
  site_url      text not null default '' check (site_url = '' or site_url ~ '^https?://'),
  hook_secret   text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),   -- database -> function
  bot_secret    text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),   -- Telegram -> function
  push_public   text not null default '',
  push_private  text not null default '',
  bot_username  text not null default '',
  busy_until    timestamptz not null default '-infinity',
  last_error    text not null default '',
  last_error_at timestamptz
);
insert into public.delivery_settings default values;

-- One login can be on several phones: two students can share a club's admin login.
create table public.telegram_links (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  chat_id     bigint not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, chat_id)
);
create index telegram_links_chat_idx on public.telegram_links (chat_id);
create table public.telegram_codes (
  code        text primary key,
  user_id     uuid not null unique references public.profiles (id) on delete cascade,
  expires_at  timestamptz not null
);
create table public.delivery_queue (
  id               bigint generated always as identity primary key,
  notification_id  bigint not null references public.notifications (id) on delete cascade,
  channel          text not null check (channel in ('push', 'telegram')),
  target           text not null,           -- the phone's address, or the Telegram chat
  tries            int not null default 0,
  due_at           timestamptz not null default now(),
  created_at       timestamptz not null default now()
);
create index delivery_queue_due_idx on public.delivery_queue (due_at, id);
create index delivery_queue_notification_idx on public.delivery_queue (notification_id);

alter table public.delivery_settings enable row level security;
alter table public.telegram_links enable row level security;
alter table public.telegram_codes enable row level security;
alter table public.delivery_queue enable row level security;
revoke all on public.delivery_settings, public.telegram_links, public.telegram_codes, public.delivery_queue from public, anon, authenticated;
grant select, insert, update, delete on public.delivery_settings, public.telegram_links, public.telegram_codes, public.delivery_queue to service_role;

-- ---------------------------------------------------------------------
-- 2. Filling the queue
-- ---------------------------------------------------------------------
-- Calls the server function. A problem here never stops the student's action.
create or replace function public.delivery_wake()
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.delivery_settings;
begin
  select * into s from public.delivery_settings;
  if s.function_url = '' then return; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using s.function_url, '{"action":"send"}'::jsonb, jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', s.hook_secret);
exception when others then
  update public.delivery_settings set last_error = left('The database could not call the function: ' || sqlerrm, 300), last_error_at = now();
end $$;

-- Once for the whole insert, so one announcement to 500 students is one call.
create or replace function public.queue_deliveries()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  if (select function_url = '' from public.delivery_settings) then return null; end if;
  insert into public.delivery_queue (notification_id, channel, target)
  select x.id, 'push', s.endpoint from fresh x join public.profiles p on p.id = x.user_id and not p.is_disabled join public.push_subscriptions s on s.user_id = x.user_id
  union all
  select x.id, 'telegram', t.chat_id::text from fresh x join public.profiles p on p.id = x.user_id and not p.is_disabled join public.telegram_links t on t.user_id = x.user_id;
  get diagnostics n = row_count;
  if n > 0 then perform public.delivery_wake(); end if;
  return null;
end $$;
create trigger notifications_deliver after insert on public.notifications
  referencing new table as fresh for each statement execute function public.queue_deliveries();

-- ---------------------------------------------------------------------
-- 3. For the server function only
-- ---------------------------------------------------------------------
-- Takes the next ones. Only one sender works at a time, because Telegram
-- allows about 30 messages a second.
create or replace function public.delivery_claim(p_max int default 100)
returns table (id bigint, channel text, target text, p256dh text, auth text, notification_id bigint, title text, body text, link text, label text)
language plpgsql volatile security definer set search_path = public
as $$
begin
  update public.delivery_settings s set busy_until = now() + interval '45 seconds' where s.busy_until < now();
  if not found then return; end if;
  delete from public.delivery_queue q where q.created_at < now() - interval '1 day' or q.tries >= 5;
  return query
  with taken as (
    update public.delivery_queue q set tries = q.tries + 1, due_at = now() + interval '2 minutes'
     where q.id in (select d.id from public.delivery_queue d where d.due_at <= now() order by d.id limit greatest(1, least(p_max, 200)))
    returning q.id, q.channel, q.target, q.notification_id)
  select t.id, t.channel, t.target, s.p256dh, s.auth, n.id, n.title, n.body, n.link,
         case p.kind when 'student' then '' else coalesce(nullif(p.full_name, ''), p.username) end
    from taken t join public.notifications n on n.id = t.notification_id join public.profiles p on p.id = n.user_id
    left join public.push_subscriptions s on t.channel = 'push' and s.endpoint = t.target and s.user_id = n.user_id
   order by t.id;
  if not found then update public.delivery_settings set busy_until = '-infinity'; end if;
end $$;

-- p_done: sent, or never possible. p_later: try again after some seconds.
-- p_gone_*: phones and chats that don't want messages any more.
create or replace function public.delivery_done(p_done bigint[], p_later bigint[], p_wait int, p_gone_push text[], p_gone_chats bigint[], p_error text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.push_subscriptions where endpoint = any (p_gone_push);
  delete from public.telegram_links where chat_id = any (p_gone_chats);
  delete from public.delivery_queue where id = any (p_done) or (channel = 'push' and target = any (p_gone_push)) or (channel = 'telegram' and target = any (p_gone_chats::text[]));
  update public.delivery_queue set due_at = now() + make_interval(secs => greatest(1, least(p_wait, 3600))) where id = any (p_later);
  update public.delivery_settings set busy_until = '-infinity',
    last_error = case when p_error = '' then last_error else left(p_error, 300) end, last_error_at = case when p_error = '' then last_error_at else now() end;
  if exists (select 1 from public.delivery_queue where due_at <= now()) then perform public.delivery_wake(); end if;
end $$;

-- The bot got "/start <code>" from someone.
create or replace function public.telegram_connect(p_code text, p_chat bigint)
returns text
language plpgsql security definer set search_path = public
as $$
declare p public.profiles;
begin
  select u.* into p from public.telegram_codes c join public.profiles u on u.id = c.user_id and not u.is_disabled where c.code = p_code and c.expires_at > now();
  if p.id is null then return null; end if;
  if (select count(*) from public.telegram_links where user_id = p.id and chat_id <> p_chat) >= 5 then return ''; end if;
  delete from public.telegram_codes where code = p_code;
  insert into public.telegram_links (user_id, chat_id) values (p.id, p_chat) on conflict do nothing;
  return coalesce(nullif(p.full_name, ''), p.username);
end $$;
create or replace function public.telegram_stop(p_chat bigint)
returns int
language sql security definer set search_path = public
as $$
  delete from public.delivery_queue where channel = 'telegram' and target = p_chat::text;
  with gone as (delete from public.telegram_links where chat_id = p_chat returning 1) select count(*)::int from gone;
$$;
-- A new password or a closed account: the phones of whoever had it are forgotten.
create or replace function public.forget_phones(uid uuid)
returns void
language sql security definer set search_path = public
as $$
  delete from public.delivery_queue q using public.notifications n where n.id = q.notification_id and n.user_id = uid;
  delete from public.telegram_links where user_id = uid;
  delete from public.telegram_codes where user_id = uid;
  delete from public.push_subscriptions where user_id = uid;
$$;
revoke execute on function public.delivery_wake(), public.queue_deliveries(), public.delivery_claim(int), public.delivery_done(bigint[], bigint[], int, text[], bigint[], text),
  public.telegram_connect(text, bigint), public.telegram_stop(bigint), public.forget_phones(uuid) from public, anon, authenticated;
grant execute on function public.delivery_wake(), public.delivery_claim(int), public.delivery_done(bigint[], bigint[], int, text[], bigint[], text),
  public.telegram_connect(text, bigint), public.telegram_stop(bigint), public.forget_phones(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 4. For the website
-- ---------------------------------------------------------------------
-- What is switched on, and is my Telegram connected? (push_key is public.)
create or replace function public.delivery_info()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('push_key', s.push_public, 'bot', s.bot_username,
    'telegram', (select count(*) from public.telegram_links t where t.user_id = auth.uid()))
    from public.delivery_settings s where public.my_kind() is not null;
$$;
create or replace function public.telegram_code()
returns text
language plpgsql security definer set search_path = public
as $$
declare c text := replace(gen_random_uuid()::text, '-', '');
begin
  if public.my_kind() is null then raise exception 'Not allowed'; end if;
  delete from public.telegram_codes where user_id = auth.uid() or expires_at < now();
  insert into public.telegram_codes values (c, auth.uid(), now() + interval '15 minutes');
  return c;
end $$;
create or replace function public.telegram_disconnect()
returns void
language sql security definer set search_path = public
as $$ delete from public.telegram_links where user_id = auth.uid(); delete from public.telegram_codes where user_id = auth.uid(); $$;
create or replace function public.delivery_test()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if public.my_kind() is null then raise exception 'Not allowed'; end if;
  if exists (select 1 from public.notifications where user_id = auth.uid() and kind = 'test' and created_at > now() - interval '30 seconds') then
    raise exception 'Wait half a minute, then try again.'; end if;
  delete from public.notifications where user_id = auth.uid() and kind = 'test';
  insert into public.notifications (user_id, kind, title, body, link)
  values (auth.uid(), 'test', 'It works', 'This is a test. KCMS messages will look like this.', '');
end $$;
-- Numbers only, never who.
create or replace function public.delivery_status()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('on', s.function_url <> '' and s.push_public <> '', 'bot', s.bot_username,
    'push_people', (select count(distinct user_id) from public.push_subscriptions), 'telegram_people', (select count(distinct user_id) from public.telegram_links),
    'waiting', (select count(*) from public.delivery_queue), 'last_error', s.last_error, 'last_error_at', s.last_error_at)
    from public.delivery_settings s where public.is_school_admin();
$$;

-- ---------------------------------------------------------------------
-- 5. Every minute: send again what failed. Needs pg_cron; without it,
--    those wait for the next notification.
-- ---------------------------------------------------------------------
create or replace function public.delivery_retry()
returns void
language sql security definer set search_path = public
as $$ select public.delivery_wake() where exists (select 1 from public.delivery_queue where due_at <= now()); $$;
revoke execute on function public.delivery_retry() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kcms-delivery', '* * * * *', 'select public.delivery_retry()');
  end if;
end $$;

update public.faq_items set answer = 'Open the bell at the top, or Me. Press Turn on for phone pop-ups, or Connect for Telegram. You can use both. On an iPhone, install the app first, then open it from your home screen and turn on the pop-ups there.'
 where question = 'How do I get notifications on my phone?' and answer = 'Install the app first. Then tap the bell and turn on Phone notifications.';
insert into public.faq_items (topic, question, answer, position) values
 ('phone', 'What does the Telegram bot know about me?', 'Only which Telegram chat is yours, so it can write to you. It can''t see your phone number or your other chats, and it never asks for your password. Send /stop to the bot to disconnect.', 4);

revoke execute on all functions in schema public from public, anon;
