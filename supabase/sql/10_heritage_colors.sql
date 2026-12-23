-- =====================================================================
-- 10 · Crimson Heritage colours
-- Run once on a database set up before December 2026. It moves the
-- clubs that still use an old starter colour to its heritage tone.
-- Colours a school admin picked by hand are left alone.
-- =====================================================================

alter table public.clubs alter column color set default '#a6192e';

update public.clubs set color = '#a6192e' where lower(color) = '#f26a55';
update public.clubs set color = '#681d2d' where lower(color) = '#6c6cf2';
update public.clubs set color = '#c9d8d6' where lower(color) = '#b8ecf4';
update public.clubs set color = '#d4ad62' where lower(color) = '#f6c945';
update public.clubs set color = '#cbd5bc' where lower(color) = '#9fd9a8';
update public.clubs set color = '#ead5d8' where lower(color) = '#f2a6c6';
update public.clubs set color = '#dcc7a1' where lower(color) = '#d9c6a5';
update public.clubs set color = '#2f5d62' where lower(color) = '#5fc4b0';
update public.clubs set color = '#5b2a4e' where lower(color) = '#b48cf2';
update public.clubs set color = '#2e3a5c' where lower(color) = '#6fa8f2';

revoke execute on all functions in schema public from public, anon;
