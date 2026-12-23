-- =====================================================================
-- OPTIONAL starting data: the 9 clubs from the school's club template.
-- Run LAST (after all the numbered files) if you want them. Everything here can be changed
-- or removed later from the admin page, so nothing is fixed in the code.
-- =====================================================================

insert into public.clubs (slug, name, tagline, description, color, sort_order) values
  ('mini-media-art', 'Mini Media & Art Club',
   'Draw, write, report and create.',
   'To develop students'' communication, reporting, artistic, and creative skills through school media, drawing, writing, and other artistic activities.',
   '#b3142a', 1),
  ('charity-adikha-flet', 'Charity & ዓድኻ ፍለጥ Club',
   'Help others and know your country.',
   'To develop students'' spirit of helping others, volunteerism, social responsibility, and knowledge of their local community, culture, history, and environment.',
   '#d4ad62', 2),
  ('health-campus', 'Health & Campus Beautification Club',
   'A cleaner, healthier school.',
   'To promote personal hygiene, healthy lifestyles, sanitation, environmental awareness, waste management, and environmental conservation.',
   '#e8cdb5', 3),
  ('girls', 'Girls Club',
   'Confidence, leadership and opportunity.',
   'To empower girls by promoting confidence, leadership, academic achievement, gender equality, self-protection, and active participation in school activities.',
   '#f3d3d6', 4),
  ('sport', 'Sport Club',
   'Play, compete and stay fit.',
   'To promote physical fitness, teamwork, discipline, sportsmanship, talent development, and healthy competition among students.',
   '#5a3022', 5),
  ('science-innovation', 'Science & Innovation Club',
   'Ideas, experiments and builds.',
   'To develop scientific thinking, creativity, technological skills, experimentation, innovation, and problem-solving abilities.',
   '#7a1220', 6),
  ('civics-ethics', 'Civics & Ethics Club',
   'Good citizens, fair choices.',
   'To promote good citizenship, ethical behavior, honesty, respect for diversity, democratic values, peace, human rights, and responsibility.',
   '#f1deb8', 7),
  ('young-explorer', 'Young Explorer Club',
   'Curious minds, hands-on discovery.',
   'To develop children''s curiosity, creativity, teamwork, and problem-solving skills through exploration and hands-on learning.',
   '#8f5f3f', 8),
  ('english-learning', 'English Learning Club',
   'Speak, read and write with confidence.',
   'To improve students'' English language skills through interactive activities, group discussions, and regular practice, while building confidence and effective communication skills.',
   '#d98088', 9);

-- Switch on Showcase, Contests and Kallamino News for the Mini Media & Art Club.
-- (The school admin can change this any time on the admin page.)
update public.clubs set features = array['showcase', 'contests', 'news'] where slug = 'mini-media-art';

-- Charity & ዓድኻ ፍለጥ: donations, heritage stories and the quiz.
update public.clubs set features = array['donations', 'heritage', 'quiz'] where slug = 'charity-adikha-flet';

-- Health & Campus: Trace it, Fix-it board, clean areas, campaigns, Ask, tip of the week.
update public.clubs set features = array['trace', 'fixit', 'clean', 'campaigns', 'ask', 'tips'] where slug = 'health-campus';

-- Girls Club: role models, scholarships, safety & support (with starting help contacts).
update public.clubs set features = array['rolemodels', 'scholarships', 'support'] where slug = 'girls';
select public.seed_support_contacts(id) from public.clubs where slug = 'girls';

-- Sport Club: football (teams, players, competitions, matches) and field & equipment requests.
update public.clubs set features = array['football', 'facilities'] where slug = 'sport';

-- Science & Innovation: projects, ideas and polls, classes & competitions, weekly challenges, the lab.
update public.clubs set features = array['projects', 'ideas', 'opportunities', 'challenges', 'lab'] where slug = 'science-innovation';

-- Civics & Ethics: suggestions and polls, debates, elections, quotes & rights, ethical experiences.
update public.clubs set features = array['ideas', 'debates', 'elections', 'rights', 'ethics'] where slug = 'civics-ethics';
select public.seed_civics_cards(id) from public.clubs where slug = 'civics-ethics';

-- Young Explorer: discoveries, exploration challenges, discussion and polls.
update public.clubs set features = array['discoveries', 'explore', 'ideas'] where slug = 'young-explorer';

-- English Learning: word of the day (two weeks ready), library, funny mistakes, chain story, guessing game.
update public.clubs set features = array['words', 'library', 'mistakes', 'story', 'guessing'] where slug = 'english-learning';
select public.seed_words(id) from public.clubs where slug = 'english-learning';

-- Every club: events. Sport: the sports it offers. A real photo for each club.
select public.setup_live();
