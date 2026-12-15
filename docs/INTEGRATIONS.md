# Music, Tesla, Eden and Nectar

* **Music is a remote** (`server/music.mjs`): Spotify's Web API (its token in `<state dir>/spotify-token`, 0600) or YouTube Music
  by MPRIS or the pane's tab, asked only while a page listens. **Every field a source says goes through
  `music-said.mjs`**; covers only from `COVER_HOSTS`. The library is read when asked (`music-library.mjs`). No control
  is drawn twice (`stripHas`). → `music*.test.mjs`, `music-*.mjs`
* **The car** (`server/car/`, `setup.car`): a Tesla, by its owner's app. **A reading never wakes it**: Tesla's copy,
  the car itself only when `worthAsking` or ↻, paced by the month's dollars (`paceWait`); a wake is a press's, asked
  first. What Tesla's copy lacks is not stored (`drivesIn`). **Its place, VIN, tokens and keys stay on the server**;
  unlock is off at first. → `car*.test.mjs`, `car.mjs`
* **Eden, your desk** (`server/eden.mjs`, setup.eden): its web app's GraphQL, signed in by the session in
  `<state dir>/eden-session` (0600, written by `PUT /api/eden/session` only), renewed only from a signed-in answer.
  **A booking is real**: a free desk, on a press, a cancel only of one shown (`book`); a switch is Eden's edit of it, never a cancel and a book (`move`). Floor plans are cropped and
  shrunk once into `eden-plans/` (`planInk`), faces served by the board: nothing from elsewhere. → `eden*.test.mjs`,
  `eden.mjs`
* **Nectar's shoutouts** (`server/nectar.mjs`, setup.nectar): its web app's backend with the `a_nectar` token in
  `<state dir>/nectar-token` (0600, written only by `PUT /api/nectar/token`, never logged). **A shoutout is real**:
  sent only by a press, its text `@user +N why #Value…` (`commandOf`: the values last; `whyText` tags nothing in the
  why), Nectar's doubts shown before it is sent again (`user_warned`), undone within a day. Claude's draft and
  Improve (`improve`, in `setup.nectar.style`) only fill the box. → `nectar.test.mjs`, `nectar.mjs`
* **Book for me and Keep trying book without a press** (`server/eden-auto.mjs`, `setup.eden.auto`, off at first): each
  office day as Eden opens it (`ahead` hours), your desks in order, then watched (`watch`) till one frees or a better
  one does, switched by Eden's edit (`moveDesk`). **A day that had a desk of yours is never booked again by the board**
  (`seen`), nor a day off; its state is `eden-auto.json` (0600). → `eden-auto.test.mjs`, `eden-auto.mjs`
* **The desk shows today till `prefs.edenUntil`** (18:00), a desk or not, then the next office day (`edenFocus`).
  → `eden.mjs`
