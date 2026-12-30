# After setup: check that everything works

Do this once, after the Setup steps in the README, on a phone and a computer.
It takes about 30 minutes. Make a few test accounts first (School admin →
People → Import list), for example two students and one login for each club,
and delete them afterwards.

Tick each line. If something doesn't work, note the page, the account and what
you saw.

## 1. Logging in

- [ ] A student logs in with the username and password from the list.
- [ ] Closing and opening the browser: the student is still logged in.
- [ ] A club admin login asks for the password again after 1 hour without use,
      and after the browser is closed.
- [ ] The school admin is logged out when the browser is closed.
- [ ] A disabled account can't log in (School admin → People → turn it off).
- [ ] The account picker shows both accounts on a phone used by a student who is
      also a club admin.
- [ ] The login page and the home page show our campus from the air. Girls Club, Science, Civics, Young Explorer and Health show photos of our own school (an admin can pick another in *Welcome page → Change photo*).

## 2. Joining clubs and announcements

- [ ] A student asks to join a club. The club admin gets a bell notification.
- [ ] The club admin approves. The student gets "You're in …".
- [ ] A club announcement reaches members only. School news reaches everyone.
- [ ] The school admin sees member **counts**, not names.
- [ ] School admin → **Clubs** says how many club admin logins are made. A **+** makes a missing one.
- [ ] **+ Add an admin** makes a second login for a club. Both admins get the next join request; when one approves it, the other sees that under **Admins of this club**.
- [ ] Club dashboard: the bar at the top jumps to each part. A number shows where something waits, and goes away when it is done.

## 3. Mini Media & Art Club

- [ ] The Media admin posts a photo (from a phone camera), a text piece and a Telegram link.
- [ ] Photos open full size and download.
- [ ] A contest: students vote, results show at the end, the winner appears in the Collection.
- [ ] The Art admin can't edit the Media admin's posts.
- [ ] After 10 photos in a week, the 11th is refused with a clear message.
- [ ] Kallamino News: write a story with a cover photo; it shows on everyone's home page.

## 4. Charity & ዓድኻ ፍለጥ Club

- [ ] A student promises to give. Only the charity admin sees the student's name.
- [ ] The charity admin marks it received. The student gets "Thank you!".
- [ ] A Guess the place quiz: one guess per student; the answer appears when it closes.

## 5. Health & Campus Club

- [ ] **Trace it** in the menu opens the 3D map. Tap a place (or type its name): a pin drops there.
      Press **Report a problem here**, describe the place, choose **No recycle bin**, Send.
- [ ] The Campus admin gets a notification with the place and the text, and sees who sent it;
      another student can't see it yet. After **Approve** they see it without the name, and can press **Me too**.
- [ ] The Campus admin presses **Fixed**: the student is told, and the pin leaves everyone's map.
- [ ] Fix-it: a student reports a problem; another student can't see it until the Campus admin presses **Approve**.
- [ ] Fix-it: an approved report moves Seen → Fixing → Fixed with before/after photos. The student
      is told at each step.
- [ ] Clean areas: scores saved for this week show in the ranking.
- [ ] Campaigns: a student signs up, the admin ticks who came, the top helpers update.
- [ ] Tip of the week shows on the Tips tab.

## 5b. Girls Club

- [ ] Role models: the admin posts an interview with a photo; members get a notification; **Inspired me** counts.
- [ ] A student suggests someone; the admin sees the name but not who suggested it.
- [ ] Scholarships: post one with a deadline 5 days away. A student taps **Save** and gets
      "5 days left to apply" (if pg_cron is on, the next morning; otherwise when she opens the tab).

## 5b2. Scholarships and Other clubs

- [ ] As a club admin, open **Scholarships → New scholarship**: your club is filled in. Choose **Only members of the club**, post.
      A member sees it, another student doesn't.
- [ ] As the school admin, post one for the **Whole school**: every student sees it and gets a notification.
- [ ] As the Girls admin, post one with **Both pages**: it shows on the Girls Club page and on Scholarships.
- [ ] As the school admin, **Clubs → Other clubs → Add** a club, then press its **+** to make the admin login.
      Students find it under **Other clubs**, not under Clubs, and can ask to join.

## 5c. Sport Club

- [ ] The football login adds 4 teams with colours and their players ("Add several" is quickest).
- [ ] New competition → Knockout → tick the teams → **Make bracket**. Semi-finals and a final appear.
- [ ] Teams → **Manager**: type a student's username. That student gets a notification and a **My team** tab.
- [ ] The manager marks a player injured and sends a line-up. Another student can't see it before kick-off.
- [ ] From kick-off the match says "The match is currently being played" and shows only the line-ups. A team that sent
      nothing says "Line-up not available".
- [ ] After 2 hours it says "Match ended, waiting for the result" and the sport admin gets "Add the result".
- [ ] **Add the result**: goals and cards, score, ratings, man of the match. Students see nothing until **Publish result**;
      then members get "Full time: …" and the winner appears in the final.
- [ ] Sports: a new sport takes an uploaded picture; at 10 sports the button is off.
- [ ] A drawn knockout match with penalties sends the penalty winner through.
- [ ] A league: **Make fixtures**, play a few, check the table order and points.
- [ ] On a phone, the match page shows both line-ups on the pitch without names going off the edge.
- [ ] A student asks for the field at a time that's already booked: the field login can't approve it.
- [ ] Equipment: approving more balls than you have is refused; after "Returned" they're free again.

## 5d. Tournaments

- [ ] Competitions → **New tournament**: Boys → Groups + knockout → 8 teams → tick 2 strong teams → Do the draw → dates → Create.
      Members get "The draw … is out!" and can watch it on the Tables tab.
- [ ] A student predicts a score (Predict tab or the match page) and can change it until kick-off, not after.
- [ ] Save the last group result: the knockout stage appears by itself (A1 v B2, B1 v A2).
- [ ] After the result is published, students vote for the fans' man of the match.
- [ ] Save the final: the tournament closes, members get "🏆 … win …", and the Tables tab shows the champions and awards.
- [ ] **Poster** downloads a picture that looks right on a phone.

## 5e. Science & Innovation Club

- [ ] A member registers a project; the science login approves it; the member ticks a step, writes a note and adds a teammate; the name, text and photo can't be changed any more.
- [ ] A challenge: a student answers once; the solution and points show only after it closes.
- [ ] A competition with a link: **Apply** opens it, **Save** keeps it.
- [ ] The lab: a loan for more than is free can't be approved; a build shows the missing part.

## 5f. Civics & Ethics Club

- [ ] A debate: sign up, vote, open the second vote, close it: the result shows who changed more minds.
- [ ] An election: two students stand, the admin approves them, voting opens, each student votes once.
      Before it closes nobody sees counts, the admin included. After it closes everyone does.
- [ ] A student shares an idea and an ethical experience: both show at once, and the Civics admin gets a notification for each.
- [ ] Another student presses the flag on one: the admin is told. **It's fine** clears it. After 3 reports it is hidden until then.
- [ ] The admin opens a post, takes it down with a note, and the writer sees why.
- [ ] A student sends a quote with who said it. Nobody else sees it until the admin approves it.
- [ ] A story with a hidden name shows "Name hidden"; the admin sees the name only after pressing Show name.
- [ ] Turn off a student's account from a post. The login page names the club; "Turn back on" works.
- [ ] The 11th field or equipment request of the day says "Limit reached".
- [ ] Change the time of a challenge, close it, and check that students get the answer in a notification.

## 5g. Young Explorer Club

- [ ] A student sends a photo for a challenge; the admin approves it; the points show.
- [ ] A discovery with a photo shows only after it is approved.

## 5h. English Learning Club

- [ ] Today's word shows and the sound button reads it; tomorrow's word doesn't show to students.
- [ ] A student starts a chain story: others see it only after the English admin approves it. The same for every sentence. Three reports hide a sentence until the admin looks.
- [ ] A student sends a funny mistake and nobody answers: after 5 minutes everyone sees it. Send another one and press **Don't approve** in the bell within 5 minutes: it never shows. The same with a guessing game.
- [ ] A library post waits until the admin approves it, also after an hour.
- [ ] A guessing game: the maker can't guess; the right answer wins 3, 2 or 1 points.

## 5i. Home, events, sports and photos

- [ ] Home greets you by name, shows something to do, and the ring moves after you vote or answer.
- [ ] **Every club shows a photo that fits it** (home, club page, headings). Change any you don't like in Welcome page → Change photo.
- [ ] Club admin: post an event. A member gets a notification, taps "I'm coming", and the admin sees the name.
- [ ] The event is in the week row on Home. "Add to calendar" opens the phone's calendar.
- [ ] Sport admin: add training days and a coach to Football. A student taps "I want to play".
- [ ] Search finds the event. Me shows a badge. Help opens, and the school admin can add a question.
- [ ] Change password: a wrong current password is refused; after changing, the new one works.

## 6. Phone pop-ups and Telegram (after README step 6)

- [ ] School admin → **Phone messages**: both lines have a check mark.
- [ ] Student: bell → **Phone pop-ups → Turn on**, allow it, then **Send me a test**. Close the app: the pop-up comes.
- [ ] Student: bell → **Telegram → Connect → Open Telegram → Start**. The bot says "Connected to" and the name.
- [ ] Club admin: connect too. A student asks to join: the admin's phone gets it within a few seconds.
- [ ] Post an announcement and an event: members get both. **Open in KCMS** opens the right page, after the login if needed.
- [ ] Send `/stop` to the bot: no more messages there.
- [ ] An English admin with Telegram connected gets a new library post with **Approve** and **Don't approve** and presses one: the message says what happened, and the student gets a notification.
- [ ] Reset that student's password: Telegram shows as not connected again.

## 7. Speed and install

- [ ] **Install app** (avatar menu) adds KCMS to the home screen.
- [ ] Second visit opens fast; photos load from the phone's memory.
- [ ] With the internet off, pages you've visited still open (data shows when back online).

## 7b. Look

- [ ] The login page shows the KCMS logo; the side menu and phone top bar show the red K.
- [ ] Remove and re-add the app on one phone: the home-screen icon is the red K.
- [ ] The first time a student logs in, five short welcome cards appear; they don't come back. **Me > Show me around** opens them again.

## 8. Privacy checks (important)

- [ ] Logged out, open `https://YOUR-SITE/home.html`: you're sent to the login page.
- [ ] A student can't see another student's promises, Trace it/Fix-it names, questions, or Girls Club messages.
- [ ] The school admin can't see who joined which club, who donated, who asked what, or the Girls Club inbox.

When all lines are ticked, delete the test accounts.
