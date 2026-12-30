# KCMS

Kallamino Club Management System: one place for the school's clubs.
Students log in, see their clubs and the news, and ask to join new
clubs. Each club has its own admin logins, and the school has one big
admin page.

Nothing about the clubs is written into the code. Clubs, logins and
announcements all live in the database and are managed from the
admin pages.

## Who can do what

| Account | Can do | Can't do |
|---|---|---|
| **Student** | Log in (stays logged in on the device), see all clubs, ask to join, cancel or leave, read school news and news of clubs they're in | See inside clubs they haven't joined |
| **Club admin** (one login for each person, as many as a club needs) | Approve or decline join requests, remove members, post and delete club announcements, write the club's welcome page | See or change any other club |
| **School admin** | Add, edit, hide and delete clubs; create club admin logins; add or import students; reset passwords; turn accounts off; post school news; preview every club page | Change a club admin's work (announcements, members, welcome text), or see who joined which club (only counts) |

### Two pages for the whole school

- **Scholarships** (in everyone's menu). Every club admin posts for their own club, and the school admin for any club or the
  whole school. A post shows at once, and the admin chooses who sees it: everyone, or only that club's members. Students see
  Open / Saved / Closed with a countdown, **Apply** and **Save**, and get reminders 7 days and 1 day before the last day.
  The school admin can edit or delete any post.
- **Other clubs** (in the students' menu). The school's smaller clubs. They work like the nine main clubs: join requests,
  members, announcements, events, bans and their own admin login. The school admin adds them under **Clubs → Other clubs → Add**
  and can switch on more pages for each one later. A club stays on the page it was made for.

These rules are enforced by the database itself (`supabase/sql`),
not only by hiding buttons.

## Logging in

The login page remembers accounts used on that device (names only, never passwords).

| Account | Next visit |
|---|---|
| **Student** | Tap their name and go straight in. They stay logged in until they press Log out. |
| **Club admin** | Tap the admin account and type the password. The login ends when the browser is closed, or after **1 hour** without activity. |
| **School admin** | Tap the account and type the password. The login ends when the browser is closed. |

Club admins are students too, so one phone can hold both. The login page
shows both accounts, and **Switch account** in the avatar menu moves between them.
If a device only has a student account, the login page is skipped completely.
Each remembered account has an **×** to forget it on that device (useful on shared computers).

## Club features (switched on per club)

The school admin turns features on in **Clubs → edit (pencil)**. Any club can use
any feature; nothing is built for one club only.

| Feature | Club admin | Students (members or not) |
|---|---|---|
| **Events** (all clubs) | Posts an event with a photo, date, place and a number of places; sees who is coming and copies the list; people are told when the time or place changes | "I'm coming", places left, add to the phone's calendar, share. A reminder the day before |
| **Sports** | Adds the sports the club offers (football, basketball, volleyball, athletics, table tennis, chess are ready): photo, training days, place, coach; sees who signed up | Tap "I want to play" |
| **Showcase** | Posts photos (up to 10 per post), writing (poems, stories, ideas) shown on a coloured background, and Telegram video links | Browse, open, like, download photos, save writing as a picture |
| **Contests & Collection** | Starts a contest (e.g. "Artwork of the Month"), chooses Images, Writing or Mixed, picks entries from the Showcase, sets the end time, sees live results | Vote once per contest (can change until it ends); results appear when voting ends |
| **Kallamino News** | Writes newspaper-style stories: section, headline, summary, reporter, cover photo with caption, subheadings, quotes and lists; marks one top story | Read the front page, filter by section, open full articles. The latest stories also appear on everyone's home page |
| **Donations** | Starts donation drives (money or things, with a goal, deadline and cover photo), puts small needs on the item board, lists the organizations the club helps, and marks promises as received | Promise to give ("I'll give"), see progress bars (solid = received, striped = promised), cancel their own promise before it's handed in |
| **ዓድኻ ፍለጥ stories** | Writes local history and culture stories in its own paper (same editor as the News) | Read the stories, filter by section |
| **Guess the place** | Posts a photo of a place with 4 choices, the right answer, a short story and a closing time; sees live results | One guess per quiz; the answer, everyone's percentages and the story appear when it closes. Monthly leaderboard of the top 10 |
| **Trace it** | Gets every new report first and presses **Approve** or **Don't approve** (with a reason). Sees who sent it, on the map and in a list; marks it **Fixed** (the student is told) or deletes it | Anyone in the school finds the place on the 3D map, describes it in words, and chooses the problem or types it (🗑️ trash, ♻️ no recycle bin, 🧼 no soap, 🚰 broken tap, 🚽 dirty toilet, 💧 leak, 💡 light, 🪑 desk, 🦟 insects, ⚠️ unsafe). Others press **Me too**. Reports clear after 7 days |
| **Fix-it board** | Gets every new report first and presses **Approve** or **Don't approve** (with a reason). Then moves each report **Seen → Fixing → Fixed** and adds before/after photos (they count toward the weekly photos); sees who reported it | Report a problem spot (pick the place, write a line), tap **Me too**; the worst problems rise to the top. The reporter (and everyone who said Me too) is told at each step. Fixed reports stay 30 days |
| **Clean areas** | Lists each class with its cleaning area, scores every area 1–10 each week | Ranking table for the month; the month's best average gets a gold banner in the **Collection**, kept forever (ties: all top classes) |
| **Campaigns** | Creates cleanup days or tree planting (date, place, spots), sees sign-ups, ticks who came | Sign up while there's room, cancel before it starts. **Top helpers** board (this month and all time) |
| **Tip of the week** | Posts short tips on styled text cards (no photos) | The newest tip, big, plus earlier tips |
| **Role models** | Posts an interview: one photo, who she is, and her answers (1 to 8 questions; suggested questions are one tap away). Sees students' suggestions of who to interview | Read the interviews, filter by teacher / student / alumna / professional, tap **Inspired me**, suggest someone |
| **Scholarships** | Posts a scholarship: the poster plus deadline, who can apply, documents, how to apply and a link. Chooses for each one if it shows on the Girls Club page, on the school's Scholarships page, or on both. Sees how many saved each one | Open / Saved / Closed lists with a countdown; **Save** one to get reminders 7 days and 1 day before the deadline |
| **Football** | Adds teams (kit colours), players and one **manager** for each team (any student, by username). Creates competitions (league, knockout, or groups then knockout) with its own points and tie-break rule; the system makes the fixtures or the bracket. After kick-off the admin adds goals, assists, cards, substitutions, ratings and man of the match, and presses **Publish result**. The admin sees which line-ups were sent but can't edit them | Before kick-off: teams, day, time and place. From kick-off: "The match is currently being played" with both line-ups on one pitch, no score. After 2 hours: "Match ended, waiting for the result". When the result is published: score, timeline, ratings, man of the match. **Tables** and knockout **brackets**, **Teams** with squads and player pages, **Stats** leaders. Girls and boys filters everywhere |
| **Team managers** | | The manager gets a **My team** tab: chooses the formation, who starts and who is on the bench, until kick-off. Then it locks and everyone sees it. Marks players injured or fit (an injured player can still be picked; the line-up shows it). A reminder comes a day before if nothing was sent. Never sent: the match page says "Line-up not available" |
| **Tournaments** | **New tournament** wizard: girls/boys/mixed → knockout, league or groups + knockout (once or home and away, two-leg knockouts, third-place match, points) → number of teams (pick, pick at random, or add new ones) → a random **draw** with optional pots that keep strong teams apart → dates. After each result the system re-ranks; when the groups end it makes the knockout itself (group winners meet runners-up of another group); when the last match ends it crowns the champion and gives the awards | Watch the **draw** replayed team by team. **Predict** scores before kick-off (exact 3 points, right result 1) with a leaderboard. Vote for the **fans' man of the match**. **Highlights** (underdog wins, 3-in-a-row streaks, big wins, hat-tricks), **team of the round**, award races, fair-play table, and when it ends: champions, runners-up, third place, Golden Boot, Golden Glove, Best Player, Playmaker, Fair Play, Top Predictor, Fans' Favourite and the Team of the Tournament. A **poster** (1080 × 1350) to share on Telegram |
| **Field & equipment** | Keeps the equipment list, approves or declines requests with a message, marks equipment returned. The field can't be double-booked and no more items are lent than exist | See when the field is booked this week, ask to use it or borrow equipment (shows how many are free), cancel |
| **Ideas & polls** (Science, Civics) | Science: checks each idea before it is public. Civics: ideas show at once; the admin gets a notification, can take one down, see who wrote it and ban the writer. Answers it, moves it Planned → Being done → Done, pins the best. Runs polls | Share an idea (name can be hidden), support, comment, report a bad comment, vote in polls. Results show after voting |
| **Exploration ideas** (Young Explorer) | Checks each idea first | Share where to explore next; **like or dislike** (one choice, changeable). Only the counts show, most liked first |
| **Projects** | Approves registrations, can edit any project | Members register a project (category, team, description, photo). After approval the name, text and photo are locked for the student. The owner adds **teammates** by username; all of them tick off steps and write progress notes. Everyone can follow |
| **Classes & competitions** | Posts an online class or competition: poster, deadline, link (same tool as Scholarships) | Open / Saved / Closed, **Apply** button, reminders 7 days and 1 day before |
| **Weekly challenges** | Writes a multiple-choice or short-answer question with a solution. The system marks it | One answer each; result, solution and points when it closes; monthly and all-time table |
| **The lab** | Lists equipment and parts, approves loans (never more than exist), marks them returned, checks build ideas | See what is free, ask to borrow, suggest a build. Each build shows **We can build this now** or which parts are missing |
| **Debates** | Announces a motion, opens the second vote after the speeches, closes it, names the best speaker | Sign up to speak for **Agree** or **Disagree**; the audience votes Agree, Disagree or Still thinking, before and after. The side that changed more minds wins |
| **Elections** | Sets positions, seats, who votes and when; adds the candidates (name, grade, what they promise; words only) until voting opens | Read about the candidates, cast one secret ballot, see results when voting closes |
| **Quotes & rights** | Edits the cards (8 rights and 4 quotes are ready). Approves the quotes that students send, or corrects them first | Send a quote with who said it; one quote a day, and students' rights in plain words with the article they come from |
| **Ethical experiences** | Stories show at once; the admin gets a notification, can take one down, see who wrote it and ban the writer | Share a true story about doing the right thing; name hidden by default |
| **Discoveries** | Checks posts before they are public | A photo of something found and what they noticed; Wow and comments |
| **Exploration challenges** | Writes clues, approves the photo proofs | Find it on campus, send a photo, earn points and ranks (Scout → Master explorer). Approved finds show under the challenge until it closes |
| **Word of the day** | Adds words with 1 to 3 sample sentences ahead of time, one by one or many at once (14 are ready) | A new word every day with how to say it and sample sentences. Students only read |
| **Library** | Adds and checks books, texts, quotes and students' writing | Read, like, share |
| **Funny mistakes** | Has 5 minutes to approve or stop a new one; after that everyone sees it, and the admin can take it down or ban the writer | Share what you said and what you meant |
| **Chain story** | Approves every new story and every sentence, with no time limit; picks which waiting sentence comes next; ends or deletes stories | Start a story or send one sentence; never two in a row |
| **Guessing game** | Has 5 minutes to approve or stop a new game; after that it is on, and the admin can delete it or ban the maker | Describe a film, singer, character… in 3 clues; others guess. Fewer clues, more points |

### Club admins

The nine main clubs start with the 11 logins below, and every club on the **Other clubs** page with `<club>-admin`. Each login opens its own dashboard with only the parts it runs:

| Club | Admin pages | Login and what it runs |
|---|---|---|
| Mini Media & Art | 2 | `media-admin`: Kallamino News · `art-admin`: Showcase, Contests |
| Charity & ዓድኻ ፍለጥ | 2 | `charity-admin`: Donations · `adikha-admin`: Know your country, Guess the place |
| Health & Campus | 1 | `campus-admin`: everything (Trace it, Fix-it, Clean areas, Campaigns, Tip of the week) |
| Girls Club | 1 | `girls-admin`: everything (Role models, Scholarships) |
| Sport | 1 | `sport-admin`: everything (Football, Sports, Field & equipment) |
| Science & Innovation | 1 | `science-admin`: everything (Projects, Ideas, Classes, Challenges, The lab) |
| Civics & Ethics | 1 | `civics-admin`: everything (Ideas, Debates, Elections, Quotes & rights, Ethics) |
| Young Explorer | 1 | `explorer-admin`: everything |
| English Learning | 1 | `english-admin`: everything |

Every login of a club can also approve members, post announcements, add events and edit the welcome page.
A bar at the top of each dashboard jumps to any part, and shows a number on the parts where something is waiting.

**The easy way:** log in as the school admin and open **Clubs**. Each club shows its admins, and a **+** for each
login that is still missing. Press the +, write who it is for, then **Create login**, and copy the password.

**More than one admin for a club:** press **+ Add an admin** under the club. Give every person a login of their own; never
share a password. An admin can run everything, or only some parts. What to know:

- All admins who run a part get its notifications. Whoever is first can answer; the others see that it is done.
- **Admins of this club** on the dashboard shows who they are and **who did what** in the last 90 days. Only the admins of
  that club can read it. Students see the club's name, never the admin's, and hidden names are not in the list.
- Admins who run the same parts share the 10 photos a week, so more admins don't fill the storage faster.
- To change a name, reset a password or turn a login off: **People → Club admins**. Turning it off also stops its phone messages.

**With the Python tool** (the same 11 logins):

```
python3 scripts/import_accounts.py club-admin --club mini-media-art --username media-admin --manages news
python3 scripts/import_accounts.py club-admin --club mini-media-art --username art-admin --manages showcase,contests
python3 scripts/import_accounts.py club-admin --club charity-adikha-flet --username charity-admin --manages donations
python3 scripts/import_accounts.py club-admin --club charity-adikha-flet --username adikha-admin --manages heritage,quiz
python3 scripts/import_accounts.py club-admin --club health-campus --username campus-admin
python3 scripts/import_accounts.py club-admin --club girls --username girls-admin
python3 scripts/import_accounts.py club-admin --club sport --username sport-admin
python3 scripts/import_accounts.py club-admin --club science-innovation --username science-admin
python3 scripts/import_accounts.py club-admin --club civics-ethics --username civics-admin
python3 scripts/import_accounts.py club-admin --club young-explorer --username explorer-admin
python3 scripts/import_accounts.py club-admin --club english-learning --username english-admin
```

A login without `--manages` runs everything in one page. To change what a login runs later: **People → Club admins**,
the gear button.

**Weekly photo limit.** Each admin login can upload **10 images per week** (News cover
photos included). Drive covers, organization photos, quiz photos, Fix-it photos, role model photos and scholarship posters count too. Writing is unlimited. The week starts on Monday in the school's time
zone. Both values live in the `app_settings` table, so they can be changed without code.

**How space is saved**

- Photos are shrunk on the phone before upload: a high-quality copy (max 2560 px,
  about 0.2–0.5 MB) for viewing and downloading, and a small thumbnail for the grid.
- Writing is stored as text plus a style. It uses no photo storage at all.
- Videos are Telegram links only.
- Contests and their votes are deleted **1 day after voting ends**. The winners are copied
  into the club's **Collection**, which is never deleted (ties: all top entries win).
- **Donor privacy:** only the club's donations admin sees who promised what. Other
  students see totals and the number of people helping. The school admin sees neither.
- The answer to a quiz is stored apart from the quiz, so it can't be read before it closes.
- **Nothing works without logging in:** the website's public key can only log people in;
  every table and database function is closed to it.
- **Bans.** A club admin can ban a student from **that club only**: the student can't open it, post, comment, vote or join,
  and every other club still works. The club's page sends them to that club's admin in person; when the ban is lifted a
  member gets the place back. The school admin sees which club banned whom (not why), can lift it, and is the only one
  who can turn a whole account off (People page).
- **Sport requests:** only the field & equipment login sees who asked; the field calendar shows times and
  purposes, not names. Results are open to every logged-in account once they are published; a score, an event or a
  rating can't be read before that, and a line-up can't be read before kick-off (except by the team's manager).
- **Approved photos stay.** A student can't swap or delete the photo of an approved post or project, only delete the whole post.
- **Elections are secret.** Who voted and what was voted are kept in two separate tables with nothing that joins
  them (no names, no times on the ballots). Nobody, the admins included, can see a count before voting closes.
  Candidates and positions lock when voting opens. The one limit to know: whoever owns the Supabase project
  controls the server itself, so for an important election let a teacher hold that login.
- **What students write** (ideas, discoveries, stories, library posts, proofs) is public only after the club admin
  approves it. Comments show at once. Funny mistakes and guessing games show by themselves after 5 minutes if the admin
  does not answer. 3 reports hide one until the admin looks.
  A hidden name is hidden from students. The admin who checks that board can press **Show name** when a post breaks a
  rule (the Help page says so). The name, text and photo of an approved project are locked for the student.
- **Student photos** go only into the student's own folder, 6 a day at most, and count toward the same 10 a week.
- **Trace it privacy:** a report is public only after the Health club's Trace it admin approves it, and other students and the school admin never see who sent a report;
  only the Health club's Trace it admin does. Fixed reports disappear from everyone's map
  except the admin's and the poster's.
- Each club has a storage limit (default 200 MB, about 600 photos), set by the school admin.
  The club admin sees a storage meter.

Photos are in a public bucket with random, unguessable file names, so the site
doesn't need to create a new link for every view and phones can cache them.

## Home, search and progress

- **Home** opens with *today*: the most important thing open right now (a vote, a challenge, the word of the day…),
  a ring that fills as the student does them, a football match that is being played, and the school calendar by week or month.
  The calendar collects every date from every club by itself: events, matches, debates, clean-up days, votes, last days to apply.
- **Search** (the glass, or the `/` key) finds clubs, their parts, events, news, projects, teams, classes and words.
- **Me** shows a student their own points, level, active days and 14 badges. Nobody else can open it.
- **Help** has the questions and answers; the school admin edits them in the dashboard.
- **Change password** is in the avatar menu for every account. The current password is checked first.
- **Dashboards:** a club admin sees *Needs you* (everything waiting) and how busy the last 14 days were. The school
  admin sees the same for the whole school, only as numbers, never names.
- **Photos of our own school** (campus, assembly, graduation, STEM Center, students) are in `web/img/photos/kshs-*.webp`. They are behind the greeting and the login, on five club covers and on some headings. `club-sport`, `club-charity` and `club-english` are the pictures the school chose for those three clubs. To add one, put a `.webp` file there and add a line to `SCHOOL` in `web/js/photos.js`. Ask the people in a photo first.
- **Club photo:** each club admin picks the big photo of the club in *Welcome page → Change photo*.

## Photos of the clubs and sports

The photos behind club names, sports and headings are real photos from [Unsplash](https://unsplash.com/license) (free to use).
They are listed in `web/js/photos.js` with what they show and who took them, and the Help page credits the photographers.
They load from Unsplash's servers in the size the phone needs and are then kept on the phone. If one can't load, a real photo
that is part of the site (`web/img/photos`, 21 photos) shows instead, so there is never an empty box. Those photos are public
domain, CC0 or CC BY; keep the names in the `OWN` list, because CC BY asks for them and the Help page shows them. To change one, open a photo on unsplash.com, copy its image address, and replace the
address part in that file. The weather on the home page comes from Open-Meteo (no account needed); it hides if it can't load.

## Trace it and the 3D map

**Trace it** in the menu (and the first tab of the Health & Campus Club) opens a 3D model of the whole
campus. It has one purpose: to say **where** a problem is.

1. **Tap the place**, or type its name in *Find a place*. A pin drops there; tap again to move it.
2. **Describe the place** in words. The model doesn't show every room, so the text says exactly where.
3. **Choose the problem**: trash, no recycle bin, no soap, a broken tap and so on. Then **Send**.

If someone already reported the same thing there, the form shows it and one tap on **Me too** is enough.
The campus login of the Health club gets a notification with the place and the text, and marks it **Fixed**.
The map stops drawing when nobody touches it, so it costs little battery; weaker phones get a lighter model.
Positions were traced from satellite screenshots and a drone photo, so they are close (about 5–15 m), not surveyed.
Names of places are in `web/js/campus-places.js`.

## Notifications

The bell at the top of every page shows what's new, for example:

- **Club admins:** a new join request. **Health admin:** a new Trace it report.
- **Students:** your join request was approved, a new announcement in your club, a new
  contest, quiz or event, an event you're going to is tomorrow or has changed, your gift was received, your Trace it report was fixed.
- **Everyone:** school-wide news.

Opening the bell marks them read. They're written by the database itself, so nobody can
fake one. After the one-time setup below, the bell also offers **Phone notifications**:
they pop up like an app's (Android, and iPhone when KCMS is added to the home screen).

## Speed

- `web/sw.js` keeps the app files, fonts and photos on the device. Pages open
  instantly and photos are downloaded once.
- Home and Showcase draw immediately from the copy saved last time, then refresh.
- Photos are uploaded with a 1-year cache time (their files never change).
- After a big update, change `VERSION` at the top of `web/sw.js` so every phone
  drops its old copy.
- **Install app:** the login page and the avatar menu have an *Install app* button.
  It adds the website to the phone's home screen, where it opens full screen like an app.
  Nothing comes from an app store. On iPhone it shows the steps (Safari, Share,
  Add to Home Screen), because iPhones don't allow one-tap install.

## Design

| Colour | Hex | Used for |
|---|---|---|
| Red | `#B3142A` | buttons, active tabs, links, the logo mark |
| Brown | `#5A3022` | the side menu, dark sections, the KCMS wordmark |
| Gold | `#D4AD62` | winners, awards, the diamond in the logo |
| White | `#FFFFFF` | cards and panels |
| Light rose | `#F3D9DA` | backgrounds and secondary areas |

- **Logo:** `web/img/kcms-logo.svg` (full, on the login page) and `web/img/kcms-mark.svg` (the K mark: side menu,
  phone top bar, posters; the app icons in `web/icons/` are made from it). The arms of the K meet at a gold
  diamond, the place where the clubs come together, and the nine small diamonds under the name are the nine clubs.
  To put another logo in, replace those two files (keep the names) and the pictures in `web/icons/`.
- Fonts: Fraunces (headings), Figtree (text), Newsreader (the News, stories and the library).
- The woven *tibeb* border (as on Habesha cloth) marks club posters, the News masthead and winners.
- Club colours are shades of the same five colours. Football kit colours and player-rating colours stay as they are.
- There is one look for everyone (no dark theme).
- Movement answers what a person does (opening, moving on, finishing). Phones set to "less motion" get none of it.

## Folders

```
web/                        the website (HTML, CSS, JavaScript) - this is what gets hosted
  index.html                login
  home.html                 student home: today, calendar, my clubs, news; and all clubs (home.html#all-clubs)
  other-clubs.html          the smaller clubs; each opens in club.html like the main ones
  scholarships.html         scholarships of every club and the school, with the posting form for admins
  me.html                   my progress: points, badges, plans, password
  help.html                 questions and answers, photo credits
  club.html?c=<name>        club page: welcome + Join for visitors, news for members
  club-admin.html           club admin dashboard
  admin.html                school admin dashboard
  js/config.js              <- the only file you edit to connect the website
supabase/sql/
  01_base.sql               accounts, clubs, join requests, announcements + security rules
  02_showcase_contests.sql  Showcase, Contests, Collection, photo storage
  03_news_admins_limits.sql Kallamino News, split club admins, weekly photo limit, contest types
  04_charity_heritage_quiz.sql  Donations, organizations, ዓድኻ ፍለጥ stories, Guess the place
  05_trace_notifications.sql    Trace it reports, notifications, phone notification devices
  06_health_campus.sql          Fix-it board, clean areas, campaigns, tips
  07_girls.sql                  Role models, scholarships
  08_sport.sql                  Football (teams, players, competitions, matches, line-ups, events) and field & equipment requests
  09_tournament.sql             Two-leg ties, third-place match, the draw, predictions, fans' vote, awards
  10_heritage_colors.sql        Moves clubs that still use an old starter colour to the new heritage tones
  11_boards_polls.sql           Ideas, discoveries, stories, mistakes, library (one system), comments, polls, student photos
  12_science.sql                Projects, classes & competitions, weekly challenges, the lab
  13_civics.sql                 Debates, secret-ballot elections, quotes & rights
  14_explorer_english.sql       Exploration challenges, word of the day, chain story, guessing game, reports
  15_red_gold_brown.sql         New club colours for databases that still have an old starter colour
  16_live.sql                   Events, sports, calendar, today, my progress, search, help, dashboards, club photos
  17_trace_report.sql           Trace it: "No recycle bin", clearer messages, one more help answer
  18_safety_and_limits.sql      hidden names for the admin, turning accounts off, 10 sport requests a day, challenge times
  19_adjustments.sql           club bans, sport pictures (10 sports), team managers, publishing results, locked projects, candidates by the admin, likes
  20_trace_approval.sql        Trace it: the admin approves each report first, and the problem can be typed
  21_other_clubs_scholarships.sql  Other clubs, the Scholarships page, and Fix-it reports approved first
  22_phone_telegram.sql     every notification also as a phone pop-up and a Telegram message
  23_civics_open_posts.sql  Civics: ideas and experiences show at once, students send quotes
  24_club_admins.sql        several admins for a club: names, who did what, a shared photo limit
  25_english_checks.sql     sample sentences, the 5 minutes, approved chain stories, Approve buttons under notifications
  99_seed_optional.sql      optional: the school's 9 clubs as starting data
supabase/setup_everything.sql         all the files above in one, for a new project (made by scripts/build_sql.sh)
supabase/functions/manage-accounts   server function for creating logins and resetting passwords
supabase/functions/notify            server function that sends phone pop-ups and runs the Telegram bot
web/campus.html             Trace it on the 3D campus map (js/campus-*.js, js/trace.js)
web/img/photos              real photos that are part of the site (js/photos.js says who took them)
web/img/3d                  3D objects (js/art.js says which one goes where; made with scripts/art3d in Blender)
web/js/sample.js, web/sample/  the sample school, used only before there is a database
web/sw.js                   speed cache (app files, fonts, photos)
media/                      the video and the posters to share (not part of the website)
start.bat, make-admin.bat   Windows: double-click to open KCMS on a computer, and to make the first school admin
scripts/
  serve.py                  opens the site on this computer (what start.bat runs)
  import_accounts.py        Python tool: first school admin + student list import
```

## Setup (about 30 minutes)

### Look around first (no database, no login)

Until `web/js/config.js` has a real address, the site shows a made-up sample school. Nothing is saved. Add the account
to the address to go straight in:

- `look.html?as=student`, `look.html?as=admin` (school admin)
- `look.html?as=sport-admin`, or any other club login from the table above

On the login page the same accounts open with the password `1234`. All of this switches itself off when the database is
connected.

### 1. Create the database

1. Make a free project at [supabase.com](https://supabase.com).
2. Optional: **Database → Extensions → pg_cron** → on. It sends deadline reminders every morning; without it they
   are sent when a student opens Scholarships or Classes & competitions.
3. Open **SQL Editor → New query**, paste all of `supabase/setup_everything.sql`, press **Run** once.
   It makes every table, the security rules, the photo storage and the school's 9 clubs with all their features.
   (If the editor says it is too long, run the files in `supabase/sql/` one by one in number order, `99` last.)
4. **Already have a KCMS database?** Don't run that file. Run only the numbered files you haven't run yet, in order
   (for example only `25_english_checks.sql` if you already ran `24`), and not `99`. File `16` switches Events on for every club
   and Sports for the Sport Club, and gives each of the nine clubs a photo.
5. **Authentication → Sign In / Providers → Email**:
   - turn **off** "Allow new users to sign up" (only the school creates accounts)
   - turn **off** "Confirm email"

### 2. Add the server function

Creating logins needs a secret key, so it runs on Supabase's servers, never in the website.

1. Supabase dashboard → **Edge Functions → Deploy a new function → Via editor**.
2. Name it exactly `manage-accounts`, delete the example code, paste `supabase/functions/manage-accounts/index.ts`, and deploy.
3. Open the function's **Details** and turn **off** "Verify JWT with legacy secret". The function checks the caller itself;
   that old check refuses today's logins.

Or with the command line (it reads `supabase/config.toml`, so step 3 is done for you):

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-ID
npx supabase functions deploy manage-accounts
```

If you change the email domain from `kcms.school`, add a secret called
`EMAIL_DOMAIN` under **Edge Functions → Secrets** with the same value.

### 3. Connect the website

Edit `web/js/config.js` (on GitHub: open the file, press the pencil) and paste your **Project URL** and
**publishable key** (Supabase → **Connect**, or **Settings → API Keys**). Both are safe in public.

The **secret key** (`sb_secret_…`) never goes in the website. On older projects the two keys are called `anon` and
`service_role`; they work the same way here.

### 4. Run it on a computer

1. Install [Python 3](https://www.python.org/downloads/). On Windows, tick **Add python.exe to PATH** in the installer.
2. Get the files: on GitHub, **Code → Download ZIP**, then **Extract All**. (Do this after step 3, or do step 3 in your copy too.)
3. Make the first school admin, one time only:
   - Windows: double-click `make-admin.bat`
   - Mac or Linux: `python3 scripts/import_accounts.py school-admin`

   It asks for the Project URL, the secret key, a username and a password. The secret key is saved in `scripts/.env`
   on that computer only (it is in `.gitignore`). Never send that file to anyone.
4. Start the site:
   - Windows: double-click `start.bat`
   - Mac or Linux: `python3 scripts/serve.py`

   It opens **http://localhost:8000**. Keep the black window open; close it to stop. Only that computer can open this
   address. Phones need step 5.

Opening `web/index.html` by double-clicking doesn't work: browsers block the site's code that way.

### 5. Put it online (free)

[Cloudflare Pages](https://pages.cloudflare.com) → **Create → Pages → Connect to Git** → choose this repository.

- Build command: *(leave empty)*
- Build output directory: `web`

Every push to GitHub updates the site. The site tells search engines not
to list it (`robots.txt`, `_headers`, `noindex` tags), and nothing can be
read without logging in.

### 6. Messages on the phone: pop-ups and Telegram (about 10 minutes)

The bell works without this. After this step, everything in the bell also goes to people's phones: as a pop-up of the app,
as a message from the school's own Telegram bot, or both. Each person chooses. One bot is enough for all students and admins.

1. **Make the bot.** In Telegram open [@BotFather](https://t.me/BotFather), send `/newbot`, and choose a name (for example
   *KSHS Clubs*) and a username that ends in `bot`. BotFather gives you a **token**. It is a password: don't send it to
   anyone and never put it in the website or in GitHub.
2. **Save the token.** Supabase → **Edge Functions → Secrets** → add `TELEGRAM_BOT_TOKEN` and paste the token.
3. **Add the function.** Supabase → **Edge Functions → Deploy a new function → Via editor**, name it exactly `notify`, paste
   `supabase/functions/notify/index.ts`, and deploy. In its **Details** turn **off** "Verify JWT with legacy secret"
   (it checks every caller itself).
4. **Switch it on.** Open the website on its real address, log in as the school admin → **Phone messages → Switch on**.
   This makes the keys for the pop-ups, tells Telegram where the bot lives, and shows what is missing if something is.

If the site moves to another address later, press **Check again** there, so the buttons in the messages open the new one.

Each person then opens the bell (or **Me**) and presses **Turn on** for pop-ups or **Connect** for Telegram. On an iPhone the
app must be installed first. A new password, or turning an account off, disconnects its phones.

Turn on `pg_cron` before the SQL (step 1), so that messages that failed are sent again every minute.

Club admins get two buttons under everything that waits for them, **Approve** and **Don't approve**, in Telegram and in the
bell. If the bot was switched on before file `25` was added, deploy the `notify` function again and press the switch-on button once more.

What leaves the school: the title and the first lines of each notification go through Telegram, or through the phone
company (Google, Apple, Mozilla) for pop-ups. Pop-ups are encrypted; Telegram messages can be read by Telegram.

### 7. Fill it in

Log in as the school admin, then:

1. **Clubs**: press each **+** under *Admins* to create that login and give it to that club's leaders. **+ Add an admin** makes more.
2. **People → Import list**: paste or upload the student list
   (`full_name, grade, username, password`). Download the logins file and hand them out.
   For a very long list you can also use:
   `python3 scripts/import_accounts.py students students.csv`

### 8. Check it works

Go through [CHECKLIST.md](CHECKLIST.md) once with a few test accounts (about 30 minutes).

## Good to know

- **Free plan pause:** Supabase pauses a free project after a week with no
  activity (e.g. long holidays). Open the Supabase dashboard and press
  **Restore** before school starts again.
- **Backups:** the free plan has no automatic backups. Export the tables
  now and then (Table Editor → Export to CSV).
- **Forgotten passwords:** the school admin resets them in **People → key icon**.
