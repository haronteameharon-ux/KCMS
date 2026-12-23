-- =====================================================================
-- 15: Red, gold, white, brown and light rose.
-- Run once, after 14_explorer_english.sql. It gives the nine starting clubs
-- their new colours, unless a school admin already picked another one.
-- =====================================================================

alter table public.clubs alter column color set default '#b3142a';

update public.clubs set color = '#b3142a' where slug = 'mini-media-art' and lower(color) in ('#f26a55', '#a6192e');
update public.clubs set color = '#d4ad62' where slug = 'charity-adikha-flet' and lower(color) in ('#f6c945', '#d4ad62');
update public.clubs set color = '#e8cdb5' where slug = 'health-campus' and lower(color) in ('#9fd9a8', '#cbd5bc');
update public.clubs set color = '#f3d3d6' where slug = 'girls' and lower(color) in ('#f2a6c6', '#ead5d8');
update public.clubs set color = '#5a3022' where slug = 'sport' and lower(color) in ('#6c6cf2', '#681d2d');
update public.clubs set color = '#7a1220' where slug = 'science-innovation' and lower(color) in ('#b8ecf4', '#c9d8d6');
update public.clubs set color = '#f1deb8' where slug = 'civics-ethics' and lower(color) in ('#d9c6a5', '#dcc7a1');
update public.clubs set color = '#8f5f3f' where slug = 'young-explorer' and lower(color) in ('#5fc4b0', '#2f5d62');
update public.clubs set color = '#d98088' where slug = 'english-learning' and lower(color) in ('#b48cf2', '#5b2a4e');

-- Functions stay closed to people who aren't logged in.
revoke execute on all functions in schema public from public, anon;
