# Music, Tesla, Eden, Nectar and BambooHR

* **Music is a remote** (`server/music.mjs`): Spotify's Web API (its token in `<state dir>/spotify-token`, 0600) or YouTube Music
  by MPRIS or the pane's tab, asked only while a page listens. **Every field a source says goes through
  `music-said.mjs`**; covers only from `COVER_HOSTS`. The library is read when asked (`music-library.mjs`). No control
  is drawn twice (`stripHas`). Whose music it is has a number (`turn`): what was asked before it moved is `late`. A slider
  says what it was held over (`track`, `device`; `moved` when another); settings go one by one (`musicSet`).
  → `music*.test.mjs`, `music-*.mjs`
* **The car** (`server/car/`, `setup.car`): a Tesla, by its owner's app. **A reading never wakes it**: Tesla's copy,
  the car itself only when `worthAsking` or ↻, paced by the month's dollars (`paceWait`); a wake is a press's, asked
  first, once. Each call by itself is counted before it goes and held to what is left (`onSpend`, `mayRead`); a count that cannot be kept stops them. What a reading did not say is not stored (`noteRead`). **Its place, VIN, tokens and keys stay on the server**, out of Tesla's own errors too (`carWords`);
  unlock is off at first. **A press is of its car and its moment** (`pick`, `at`): what lets it is asked again right before anything leaves (`mayGo`), and one whose answer was lost is never sent again, nor called refused (`maybe`). What it should come to is drawn as asked till the car says so (`wish`, `guess`), never stored. **Signed in anew, nothing is read or asked till Tesla says the account has the car** (`proof`); another account's starts empty (`who`). A sign-in let go of half way comes to nothing (`tesla.turn`). Settings go one at a time (`carSet`). → `car*.test.mjs`, `car.mjs`,
  `car-edges.mjs`
* **Eden, your desk** (`server/eden.mjs`, setup.eden): its web app's GraphQL, signed in by the session in
  `<state dir>/eden-session` (0600, written by `PUT /api/eden/session` only), renewed only from a signed-in answer.
  **A booking is real**: a free desk, on a press, a cancel only of one shown (`book`); a switch is Eden's edit of it, never a cancel and a book (`move`). A press carries the booking and the seat it was on (`id`, `seat`; `sameDesk`), and Eden is read again right before. **An answer lost is looked for before it is called a failure** (`surely`), and one not whole is none (`WHOLE`): a list left out is not an empty one, nor a mutation with no word of whether it was done one that was. What is done is in its day before the day is read again (`dayDone`). The last look is kept with a mark of its session (`markOf`): another session's is not shown. Days are this machine's, which is taken to be in the office's zone; a booking's is the one in its `start_at` (`dateOfStart`). The reminder reads its day first, and is kept by day, account and office (`toRemind`). Floor plans are cropped and
  shrunk once into `eden-plans/` (`planInk`), faces served by the board, fetched from Eden's hosts alone (`imageUrl`): nothing from elsewhere. Settings go one at a time (`edenSet`), put into what the server has. → `eden*.test.mjs`,
  `eden.mjs`, `eden-edges.mjs`
* **Nectar's shoutouts** (`server/nectar.mjs`, setup.nectar): its web app's backend with the `a_nectar` token in
  `<state dir>/nectar-token` (0600, written only by `PUT /api/nectar/token`, never logged). **A shoutout is real**:
  sent only by a press, its text `@user +N why #Value…` (`commandOf`: the values last; `whyText` tags nothing in the
  why) read back with `parseCommand` first, Nectar's doubts shown before it is sent again (`user_warned`, of that very
  one), undone within a day. **Never twice**: each send is written down before Nectar is asked (`nectar-sends.json`,
  0600) under the page's `key`; the same key again is that one, and one like it that went or may have goes again only
  at your word (`again`). **To a person, not a username**: who each is
  is asked of Nectar by id right before it goes, and before the second go a new token gets (`lookUp`, `same`).
  Anything but Nectar's clear yes or no (`tookIt`) is looked for on the feed (`findSent`), then
  said to be unsure; such a one is never the board's to undo (`lost`). **One account's is never another's**: a call runs under the session it began in (`within`), every
  press says whose card it is (`who`), what is kept is that account's (`keptFor`). Off, nothing is asked. Claude's draft
  and Improve (`improve`, in `setup.nectar.style`) only fill the box. → `nectar*.test.mjs`, `nectar.mjs`,
  `nectar-edges.mjs`
* **Book for me and Keep trying book without a press** (`server/eden-auto.mjs`, `setup.eden.auto`, off at first): each
  office day as Eden opens it (`ahead` hours), your desks in order, then watched (`watch`) till one frees or a better
  one does, switched by Eden's edit (`moveDesk`). **A day that had a desk of yours is never booked again by the board**
  (`seen`), nor a day off; your bookings ahead are read whole, in every office, right before each (`hadDesk`). A watch is its office's and waits while another is shown or its weekday is off (`restWhy`); it ends with a desk of yours, a switch of your own, or Stop, after which Book for me leaves the day be too (`stopped`). With Keep trying off a full day is looked at once. **Both are the account's that switched them on** (`mayAct`, `auto.for`), and letting desks go unasked is that account's and that employee's (`mayFree`, `auto.go`), once BambooHR has said since the start whose days off they are (`awayWho`): anyone else finds them off (`askFirst`), and a page that still shows the last one cannot switch them on (`claimWhy`). A watch for a better desk is for the one booking it was asked for (`id`, `seat`). A day Eden garbles holds up no other (`eachDay`). What cannot be written down stops everything unasked till it can (`unsaved`). Its state is `eden-auto.json` (0600). → `eden-auto.test.mjs`, `eden-auto.mjs`
* **The desk shows today till `prefs.edenUntil`** (18:00), a desk or not, then the next office day (`edenFocus`).
  → `eden.mjs`
* **BambooHR's days off** (`server/bamboo.mjs`, `setup.bamboo`): its public API, signed in by your web session, as an employee may have no API key: `<company> <cookies>` in `<state dir>/bamboo-session` (0600, written by `PUT /api/bamboo/session` and, with what an answer sets, `renew`; never logged, sent to `<company>.bamboohr.com` alone). **A session refused is tried once**, then not again till another is pasted: BambooHR shuts the API on repeats. An
  empty list can mean "not allowed", so a part it would not show is said (`why`), never drawn as none. "N left" takes off this year's days ahead only when the balance was seen to fall by just them (`takesAhead`); next year's are said apart (`aheadOf`). Holidays are known till `outTill`; days past it are said to be unchecked. **A request is real**: by a press,
  with `setup.bamboo.ask` on (off at first), cancelled by a second one. **One thing at a time** (`inLine`; Eden's `edenInLine`), each bound to the session it began with (`moved`): a new look, press or pass goes through it, never beside it. A request carries the account and the days with their amounts and unit as shown (`who`, `days`, `unit`), or is refused; a press on a desk says whose desks and days off it was made on (`who`, `away`; `awayIs`). A list with one request not read whole (`requestRead`) leaves the last one standing. **A company's holidays are every country's**, yours told by the name alone (`holidayMine`). An alert names no kind of leave, no person and
  no comment. → `bamboo.test.mjs`, `bamboo.mjs`
* **A day off wants no desk** (`offWhy` in `eden-auto.mjs`): an approved whole day or a company holiday is never
  booked, watched or reminded of, unless you are coming in (`going`); part of a day (under `FULL`) or one still waiting keeps its desk. `kept` is a desk kept while you are off, never a day you come in on.
  What BambooHR says of a day (`awayFact`) is apart from what the setup makes of it (`awayOn`). A desk is booked unasked only on a reading just made (`awayRead`), or on the last one once signed out or silent for two hours. What you say of a day is put down before the wait (`autoSaid`). **A desk on one is let go by a press** (`clash`), without one only where `setup.bamboo.desks` is `go`, and only from a
  fresh look (`awayFresh`). Let go, it is kept in `freed`: the day off gone, the card offers one again (`back`) and a press books that very desk, or none. → `bamboo.test.mjs`
