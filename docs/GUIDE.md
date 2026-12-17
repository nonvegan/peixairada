# peixAIrada — the guide

Everything the [README](../README.md) leaves out: every feature, the keys, installing in full, the settings and the
setup file, and how the pictures are made.

- [The board](#the-board) · [Beside a chat](#beside-a-chat) · [Skills](#skills) · [Loops](#loops) ·
  [The rail, the list's bar and the properties](#the-rail-the-lists-bar-and-the-properties) ·
  [Make it yours](#make-it-yours) · [Keys](#keys)
- [Install in full](#install-in-full) · [Settings and setup](#settings-and-setup) · [Hacking](#hacking)

## The board

- 🚦 **Sorted by who owes whom** — in lanes: asking you, clauding, watching (Claude will come back by itself: a
  monitor or a command still running, or a wake-up it set — *wakes at 14:30 · in 52 min*), then the rest by their last
  word — ready, and idle (untouched for more than four days). Each lane's head wears its state's glyph and stays at the
  top while its lane scrolls under it; every row wears it too, and a reply you haven't read draws a bar
  down the row's left edge and puts the title in bold till you open the chat; its lane's head counts them (*3 new*),
  and a click on the count shows them alone; scrolled past, the list's end says how many are out of sight (*· 2 new*). A turn that ended on an API error, the token limit or a refusal says *stopped*
  and why on its card. *Done* is a tick you give — on its card, or ✓ Done at the top of the open chat (*Bring back* there once it is done; greyed while it is at work) — and on the chat you have open it opens the next one to do, or the home once none is left — and there, the first chat to want you again opens by itself;
  on a watching chat it says what it would end and asks once more;
  Idle and Done start folded, and a click on any lane's head folds or opens it. **+ Filter** in the list's bar shows only
  the chats Claude answered since you last looked (*New replies*), only the pinned (*Pinned only*), or only those whose
  PRs a person had a hand in. Cards are compact unless you'd rather — or large only for the chats that want you.
- 💡 **A row tells you why it's busy** — its state's glyph turns while Claude works, slower for a monitor, whose row
  keeps a light round it; a question is a red edge round the row.
- 🔔 **Alerts** — a notification when a chat finishes or needs you, answered where it shows in the app: *Reply…*
  (straight into the chat's Claude, when it runs here), *Done*, or *In an hour*, which snoozes the chat (a question's keeps
  *In 15 minutes*: a question wakes a snooze). The Dock badge counts the chats asking
  you and those with a new reply. The fish in the menu bar is dim when nothing wants you and full when something does, and
  its number is the questions alone; it floats belly-up if the server dies. Its menu lists the chats asking you, then
  *Show Board* and *Quit*.
- 🚥 **No title bar** (the app, in a window) — the window's three lights sit on the board's own top row, in the list's
  bar level with the chat's toolbar (in the toolbar with the list hidden), as Chrome keeps them in its tab strip.
  Drag the window by any empty part of that row; a double-click on it does what your Mac's title bars do. Full screen,
  they come down with the menu bar as before.
- 🔕 **A chat muted** — its card's right-click, ··· in its header, the launcher, or *Mute this chat* on its notification: no
  banner, sound or count from it, its questions included, until you unmute it. Its card says *muted* beside the project and
  keeps showing what the chat does; a click on the word unmutes it.
- ❓ **Asking** — while a chat waits on your answer, the status bar says how many and how long the oldest has waited; a
  click lists them, longest wait first — how long each has waited and what it asks —, and a row opens it. The
  launcher's *Asking you* lists them too. Back after a while, a line over the fish says what changed while you were
  out.
- 🎣 **Gone fishing** — a quiet you choose, from the status bar's right-click or the launcher: questions still ring,
  the rest waits 25 minutes and arrives as one. Red on the status bar only ever means a chat is asking you (a failed
  update or a chat-room error is amber, with a !); while you fish, a chip beside it says till when, as it does for
  notifications off, and a click on it ends the quiet it names. Settings › Appearance has a trial for the
  fish's lane: your day as its seabed.
- 📌 **Pinned** — the pin under the pointer on a card, faint over its state's circle, pins the chat; from then on the
  pin stays there, filled. On the list a pinned chat leads its lane — asking, clauding, ready or done, as it does — the
  pinned in your order and a reply moving none of them, the rest under them by last word. The list bar's pin and count (📌 7, beside *Chats*), **⌥⌘U** or + Filter's *Pinned only* show the pinned alone, in
  your order, under a head counting who asks and who is clauding; the pin again, or ⌥⌘U, is every chat. There, drag
  one between two others to reorder; ⌥⌘⇧↑ ⌥⌘⇧↓ and the
  right-click's *Move up*, *Move down*, *To the top*, *To the bottom* work anywhere. A chat ticked there stays, dimmed,
  till the head's *Clear done*. Pin one from its card's right-click (*Pin this chat*), ⌥⌘I, ··· in its header, the
  properties' Pin or the launcher too. With a project in view, the pinned are that project's. It only filters: the
  other chats' alerts come as ever. Display's *The pin* hides the card's pin.
- 🌙 **Snooze** — a card's right-click, ⌥⌘S, ··· or the launcher puts a chat away: in an hour or three, tomorrow morning
  (Settings › Chat list says when mornings start), next week, a time you pick — or until its PR comes round to you, its
  checks finish, Claude replies or its monitor ends; 1 to 9 pick. It waits in *Snoozed*, folded after Done, saying when,
  and nothing counts it; a question from it or a word of yours wakes it. A card's moon under the pointer snoozes it too
  (off in Settings › Chat list's card). Back by itself, it is at the top of its lane, marked *back* and counted a new
  reply till you open it, with one notification. Pinned, a snoozed chat keeps its place, out of sight.
- 🐙 **PRs** — on a card, a small square for each, in the colour of **its next step**, the four that need you with a
  mark of their own: *reply* (someone wrote or pushed after your last word, or a review thread waits on you), *fix*
  (its checks fail, it conflicts or is behind its base), *review* (yours is asked, or it was pushed since you
  reviewed) and *merge* (approved, green, nothing in its way). One that waits is grey, a draft hollow, one merged or
  closed dimmed. An approval alone asks nothing of you: it shows as *merge*, or *fix* when the checks are red. Under
  the title the card says the most pressing one — `REPLY #57 · 1 comment from joel` — and, when several need you,
  counts them by step (*2 reply · 2 fix · 1 review · 2 merge*), each count a way to those PRs in the properties.
  PRs stacked on each other on
  GitHub sit together, joined by a line, base first. Past four PRs the card shows the four most pressing and how many
  more (*+8*): hover it for what they are, click it for the list in the properties. A card with one PR names it
  before its square, unless the line under the title already does. Hover a square (or the number) and it lifts, with a card about its PR: the repo and state, its
  number and title, its step and why, where its review stands and whose word that is, its threads (how many wait on
  you, how many you answered, how many are resolved), CI and whether GitHub would merge it, its place in a stack, the
  other chats that hold it — each a button to that chat —, who's on it and when it last changed; click the square for
  the PR. Rest the pointer anywhere else on the card for every PR the chat has and their latest events. The chat's header has the same squares,
  with its CI on them: a red ring when it fails, a pulse while it runs, and the number's own tick, cross or ring;
  past eight PRs it counts them by step instead (↩ 2 × 2 ◎ 1 ✓ 2), each count a way to that step's PRs.
  Its tickets are dots after them, and the git mark beside them says how many PRs there are and shows them in the
  properties (as rows under the header where the properties are put away, or the window has no room for them).
  A day after a PR merges or closes it leaves the squares for the end of that list, folded under *Merged and closed*;
  a chat with none open keeps its newest square. Settings › Chat list can put them away at once, or keep them. ⌥-click a card's ✓ or ↩ (any card, with ⌥ held at work too) to delete it from the board: its claude ends, the transcript stays, and ⌥⌘K, typed, finds it again. Ticked or deleted, its place in the list offers *Undo* for four seconds, and its claude runs on till then. *Done for good* in ··· or its right-click menu keeps a chat in Done with its PRs silent.
  Where you name in one chat a PR another chat
  opened and the chat does nothing to it, the board cannot tell work from a reference and leaves it hollow: Settings ›
  PRs can let Haiku read that message and the reply after it and say which (off until you switch it on; once per chat
  and PR) — the square's card then says *by Haiku*, with an Undo.
  Take a PR off a chat from its square's right-click menu (or ⌥-click a square in the header) —
  until you name it there yourself. **A PR lives on one chat**: the one that opened it, is on its branch, pushed to it
  or reviewed it. Its move, its alert and its row on home are that chat's alone; a chat that only names it shows a
  hollow square after its own, whose card says where the PR lives, and *Make this chat its home* in the square's
  menu moves it. A reply of Claude's that lists three PRs or more the chat never touched puts none on its card.
  Wherever a PR is named — a card's lines, a row of home, the timeline — its label is a
  link to it, with a square's menu; `#12` or `widgets#12` in the transcript is one too, when the chat holds that PR.
- 💬 **Chats that talk** — when one chat messages another (Claude Code's SendMessage), the card that got it says
  *← from* the chat that sent it, and its transcript shows the message where it arrived — or *queued*, while the chat
  is at work —, the sender a click away; the sender's SendMessage links back. A message is never counted as yours.
- 🤿 **Its agents, on its card** — while a chat's sub-agents or teammates work, its card opens to a row each: what it was
  asked, what it is doing, how long it has been at it, and *quiet 4m* when it has gone silent. Three show, then *+N more*.
  One that finishes goes into a *done* row, whose click lists what each found; one that fails stays until you open the
  chat, turns the chip red and sends an alert. Click a row for its transcript, in a read-only tab beside the chat; hover
  for its worktree and totals; right-click to ask Claude to stop it. The *3 agents* chip folds the rows, and the card
  remembers. The same rows sit under the transcript of the chat you are reading. They open at every card size: under
  *Same height* the card grows while it has them, and folded or done it is back to one height. Once one has ended and left
  the card, the agent's call stays in the chat as a line of its own: *its transcript ›* still opens it.
- 🎫 **Jira tickets** — a ticket a chat names (`ACME-12`, a link, its branch) wears its status on the card and in the
  header, beside its PRs. Set your site, email and an API token in Setup.
- 🎨 **Projects** — folders, or named sets of folders, each in a colour of your choosing.
- 🐛 **A chat's icon and colour** — click the mark between the project and the title in its header (its icon, once it
  has one), right-click its card › *Icon and colour…*, or ⌥⌘L › *Icon…* or *Colour…*. One popover: whose colour, this
  chat's or all of its project's, in Claude Code's eight colours or any; then every emoji, the cursor in its search — ⏎
  takes the first found, and an emoji typed or pasted is taken at once. The ones its title calls for and your recent
  ones come first, one skin tone is kept, *More…* opens the Mac's own picker and *No icon* takes it off. For a chat
  about someone, the icon can be their **GitHub face**: the people on its PRs are a row of their own, a search finds
  them by name beside the emoji, and **@** finds anyone else — by name in your chats' repositories, or by their GitHub
  login. A title that starts with an emoji wears it as its icon, and Claude Code's `/color` colours its chat until you
  give it another. Settings › Chat list › *Icons from titles* gives every chat with none the one its title calls for.
  The icon also starts the window's title and the chat's notifications, a face there as its `@login`.
- 🏠 **Home** — with no chat open (⌥⌘0, or Home on the rail, marked when something wants you): what wants you, and why.
  Under a band of sea — a boat for each chat at work, a buoy for each question, in the light of the hour where your
  time zone's city is: dawn, day, dusk, or night under tonight's moon, the boats and buoys lit and a lighthouse on the
  point; it changes only when home comes back, never while you look — every project's chats that want you,
  each row saying it (the question itself, every PR that needs you by step — *reply*, *fix*, *review* —, the reply,
  why it is back), the PRs that are ready to merge in rows of their own (said, never counted), then the chats at work
  with what each is doing, lunch, and your day in a sentence. A row opens its chat.
- 🐟 **It moves when something happens** — counts roll to their new value, a ✓ draws itself, an answered question's
  ring closes in, a PR's CI is drawn in as it lands; a clauding card names the tool it is running, a monitor's card
  its newest event; a pixel fish in the status bar swims faster the more agents are at work, and the fish atop the rail
  floats belly-up while the board has lost its server. In the app the trackpad bumps as a divider snaps; sounds, if you switch them
  on. All of it stills under the system's *reduce motion*.
- 📊 **A status bar** — along the window's foot. On the left what waits on you: what asks you, the quiet you are in —
  notifications off or gone fishing, one chip whose click ends it —, the chat (if you have one); then the
  people on the PRs of the chats in view (GitHub's mark unfolds their faces; a face narrows the list to that person's
  chats, and again lets go) and the fish's lane. On the right the machine: a repo being cloned, the board's own
  update, loops held back, Ronaldo's goat — the goals still to go for 1,000, read from Wikipedia, its click the
  statistics there, off from the bar's right-click —, CPU and memory, your plan's limits, a meter per window, each
  named — 5h, the week, a model's own week (Fable's, on Max), a cap in money —, keeping the Mac awake — one cup whose
  word says which of three holds and whose click picks one: sleeps as usual, awake while the board runs, or awake with
  the lid closed too (by Touch ID where sudo takes it) —, and the time.
  Narrow, the bar gives way in order — the fish's lane, then words to their glyphs (the faces to GitHub's mark), then
  the meters' figures, then their names, then the faces — and the asking count and the clock never go. A click on the
  usage opens its panel (a page on a tab steps aside for it; the keys go into it, and Esc puts it away; the launcher's
  *Plan usage* opens it too): what is so (a limit reached and when it is back, else the window furthest ahead of its
  clock), each window's use against an even pace (where it would be by now, spent evenly) — in dollars for a cap in
  money; extra usage on an Enterprise seat by the month Anthropic documents, from 00:00 UTC on the 1st —, the balance of purchased usage credits if enabled in Settings, its graph
  over time — up to now or the whole window, a click on its *now*; to what is in it or to the cap, a click on its top
  — and the windows before it (‹ ›), the week by product, and your chats' tokens by project. Nothing in it is a
  forecast: every number is the usage call's or the clock's.
- 🎭 **A new chat as an agent** — ⌥⌘N's *＋ new chat* (and its *new chat — no folder*) ends its line with *as Claude ▾*: click it, or type `@`, for the
  agents a chat there can be — the folder's own (`.claude/agents`), yours, your plugins' and Claude Code's — and ⏎ takes
  one: the chat runs as it from its first word (`claude --agent`), its prompt, tools and model. The next new chat in that
  project starts on the agent you took. A PR's *Chat ▾* and ⌥⌘L by an agent's name start one too; the chat wears `@name`
  on its card and in its header, and a resume brings it back as that agent.
- 🤝 **One chat to another** — right-click a card: *Send to this chat…* writes your words into its Claude (a chat
  with no Claude running resumes in a drawer with them); ⌥⌘L's *Send to a chat…* picks one. A chat running in iTerm or
  VS Code is out of reach, and says so. *Merge with…* takes two or more chats into a new one: the board writes where
  each stands — Claude Code's own recap where it has one —, you read and change it, pick the folder, and Start opens
  the new chat with it as its first prompt; the old ones are then done for good, each marked *merged* (one at work stays
  as it is). *Fold into…* types one chat's
  handoff into another's Claude — not sent, for you to read and send — and ticks the first one done for good, so a move on
  its PRs, which go on in the other, never brings it back; or drag its card
  onto the other: the chat it would go into lights, Esc puts it back, and letting go asks before anything happens. *Branch from
  here* (a card's menu, or the chat's ···) opens a copy of the chat in a drawer of its own, to try another way while
  the first goes on as it was. A copy Claude Code made itself (`/branch`, `/fork`) wears the same *branch* word, and one `/bg` sent off says *went on*:
  the chat it left is ticked done, and its bar opens where it went.

<table>
  <tr>
    <td><img width="380" src="shots/cards-dark.webp" alt="Cards: asking, working with your move on its PR, three sub-agents, and a monitor"></td>
    <td><img width="380" src="shots/timeline-dark.webp" alt="The timeline swelled under the pointer, every day's label out"></td>
  </tr>
  <tr>
    <td align="center"><sub>asking · clauding, your move on its PR · sub-agents · watching</sub></td>
    <td align="center"><sub>point at the scrollbar and the days come out</sub></td>
  </tr>
</table>

<p align="center"><img width="760" src="shots/home-dark.webp" alt="Home: under a sunset at sea, what wants you and why, the chats at work, and the day in a sentence"><br><sub>⌥⌘0 — home: what wants you, and why</sub></p>

## Beside a chat

Each is a tab of the chat. The column is one pane, or splits into panes — side by side or stacked — when there's more than one thing to look at: the first tab beside the chat splits it in two. With the column one pane, **＋** at the right of the chat's header lists every kind of tab, each with its key, and a zsh in a new pane beside or below; split, each pane's strip ends in a + of its own, the same list, and what it opens lands in that pane — a tab open in another pane comes over. The tab in front shows its × at its right, the others theirs under the pointer; the chat's own tab has none, since ✓ Done is what ends a chat. A zsh closed by its × or ⌘W leaves *zsh closed · Undo* in its place for ten seconds, and keeps running till then: Undo brings it back as it was. The pane the keys are in has a line in the chat's colour along the top of its strip, and its front tab's mark in that colour; the others' are grey. An empty pane offers the same kinds as buttons, or takes a tab dragged onto it. A right-click on a tab, or the control at the end of a pane's strip, opens its menu in words — close it, move it to the other pane, split right or below with it, fill the column, back to one pane, close the pane —, each row with its key, and each in ⌥⌘L too. Beside it, the layout control's icon is the column's layout, and its list a picture of each — One, Side by side, Stacked, with their keys —, past two panes a grid, with Tidy. When the header is short of room, what gives way first is the PR's reason, where the properties beside the chat say it; then Done's word; then ＋ and the layout, which become rows of ···. In a web page, ⌘-click a link to open it on a tab beside the page while you stay where you are, as in a browser; ⇧⌘-click opens it and goes there.

To split by hand, as in iTerm, ⌘D opens a zsh in a new pane beside the one you are in and ⇧⌘D one below it, whatever its shape; the pane keys below work in the chat from then on (in VS Code Web the two keys are its own). With Settings › Terminal › *Auto-tiling* on (it is off at first), every new zsh or vim gets a pane of its own without asking, split from the one you are in along its longer side — a wide one side by side, a tall one stacked, as i3's autotiling does — so every terminal stays in view; ⌘2 or ⌥⌘2 turns a split after. There ⌥⌘↑ and ⌥⌘↓ go to the pane that way, ⌥⌘← and ⌥⌘→ go through the tabs and on into the pane that way at the end of a strip, and ⌥⌘⇧ and an arrow move the pane there. ⌃⌘← and ⌃⌘→ go round the tabs of the pane you are in, and ⌥⌘⇧T opens a zsh as one more of them rather than a pane of its own; ⌃⌥⌘T does the opposite, taking the tab in front out into a pane of its own. A tab can be dragged, with one pane too: held a moment at the edge of a pane, the edge says *Split right* (left, above, below), and let go there it gets a pane of its own on that side (Settings › Terminal › *Split by dropping a tab on an edge* turns that off); over another pane it says *Move here*. A pane moves by the grip at its strip's left, with no key held — or hold ⌥⌘⇧ and the pointer becomes the move cursor, four arrows, to press anywhere on a pane — and drag it onto another pane's middle or its tabs to put all its tabs there, or onto its edge to put it on that side. When the panes have got out of shape, *Tidy* in the layout control's list (or *Tidy the panes* in the chat's ···) puts them back in order: Claude's on the left, then each next one the left or top half of the room left, so the bigger ones sit left and up, every split even.

<img src="shots/chat-dark.webp" alt="A chat with Claude Code resumed in the left pane, the PR's state and CI under the header, and the repo open in VS Code Web on the right">

| Key | Beside the chat |
|---|---|
| ⌥⌘C | 🖥️ **Claude Code itself** — the real terminal: resume any chat, or take over one running in iTerm or VS Code. One running in a terminal or VS Code says so on a bar under the chat, Take over beside it; one in the background (`/bg`, `/fork`, `claude --bg`) has Attach, which opens it here and leaves it running when the drawer closes. A chat whose Claude has ended resumes on a click (or ⌥⌘C), cloning its repo first when its folder isn't checked out, and making its worktree again when that was removed (on the chat's branch). It survives the board's restarts. `/voice` works in it: the first time you talk, macOS asks for the microphone for *Claude Code* itself, under System Settings › Privacy & Security › Microphone. |
| ⌥⌘T · ⌘T | 🐚 **A shell** in the chat's folder, on a tab of its own — ⌘T opens another, or on a web page a blank tab, its address ready to type into. ⌘W closes the tab you are in, a middle click any tab with a ×. |
| ⌥⌘G | 🐙 **The PR on GitHub** — its page on a tab (a square in the header opens it too); its state, its CI and what it needs in the properties. With several, ⌥⌘G again from one picks another. |
| ⌥⌘E · ⌥⌘V | 🧩 **The in-app editor** on the chat's folder, on a tab: VS Code Web, or vim in a terminal (Settings › General › In-app editor) — or ⌥⌘V, the folder in the external editor: VS Code, or Zed (Settings › General › External editor), in its own window. A file path clicked in a chat opens there at its line. |
| ⌥⌘D | 🔀 **The chat's changes** — this turn's edits, everything uncommitted, the branch against its base, or a PR's, as a diff. Commit… and Push type into its shell; a note on a line goes to Claude. |
| ⌘2 · ⌥⌘2 | ◫ **Split** the column side by side, or stacked; drag a tab across, ⌘0 keeps the pane you are in alone. Press a tab's key again from it (⌥⌘C, ⌥⌘T, ⌥⌘G, ⌥⌘E, ⌥⌘D) and its pane fills the column (⌥⌘G with several PRs: their picker first); once more, all are back. |
| ⇧⌘⏎ | ⛶ **The pane you are in fills the column**, as iTerm's Maximize Active Pane: the rest wait behind it and the chat list stays; again, all are back. Split, each strip has a fill button too; a pane filling the column says *1 of 3 · Show all* on its strip, and a click there brings the rest back. In a drawer it never sends your draft, and neither does ⌘⏎. |

GitHub and VS Code open in the chat in the Mac app; in a browser they open in a tab of their own. In the app GitHub's pages
open on a tab of the chat and every other page in your browser, a link out of a page to another site too; Settings ›
General › Links keeps more sites in the board (an address's start each, like `github.com/acme` or `localhost:3000`), or
every page. Any part of a card can be left out, or the age and the ✓ kept at rest: Settings › Chat list holds a card with every part on it,
and a click on one flips it. The PR list under the header is as tall as you drag its foot.

<p align="center"><img width="420" src="shots/changes-dark.webp" alt="The chat's changes beside Claude: the uncommitted diff of the file it edited, Commit… and Push above it"><br><sub>⌥⌘D — the diff of what Claude just did, the list hidden for the room (⌥⌘B)</sub></p>

## Skills

⌥⌘A (the book on the rail) puts every skill your chats can reach in the chat list's place: this project's,
yours (`~/.claude/skills`), claude.ai's, your plugins', and Claude Code's own — folded, since it is there for every
chat. A name yours takes from the project's is struck through. Each row's dot is its state here; a line of bars is when it
was used. A skill's page has its SKILL.md, its files (a script says so), the chats that used it — each opens at the
turn —, whether Claude picks it or only you type it, the agents that preload it and what its line costs in every
chat's context; the four states (on, name only, `/` only, off) set it for the project, in its
`.claude/settings.local.json` — the file Claude Code's `/skills` writes. **Cost** shows each folder's listing against
Claude Code's budget; **Gallery**, what the marketplaces you added offer, with what each plugin brings — installing is a
chat that runs `claude plugin install`, so you see it. **＋** makes one: described, and a chat writes it with
skill-creator; from a chat, which a new chat reads to draft one (a card's menu and the chat's ··· have *Make a skill
from it*); or blank, its folder and SKILL.md in the project or in yours, opened to write. A copy or a move home is a
chat you watch. A skill used shows as a line in the transcript, its page a click away; the chat's properties list the
ones it used. ⌥⌘K finds one after a `/`, as it is typed in a chat (its box's Skills, or ⇥, types it). Esc or ⌥⌘A again gives the chat back.

**Edit** — or a double-click on its text — turns the SKILL.md tab into its source, coloured: Tab indents, a list goes
on at ⏎, ⌘S saves and stays, Save saves and goes back to reading. Over it, its header as a form (name, who calls it,
the description and its count, the tools); under it, what Claude sees — its line in every chat's list of skills and
its share of the 1,536 characters. Write · Split · Preview; ⌘F finds and replaces. A file of its Files tab opens
read-only, and Edit makes it writable. A save never goes over a change made since you opened the file — a chat's, a
pull —: the editor shows it, and you take theirs or keep yours; if you had typed nothing, it takes the new text. An
unsaved edit stays in this browser, a dot on its row, till you save it or Cancel. Select a passage, then *Ask
Claude…*: a chat starts in the project with it and your words. The board edits a project's skills and agents and
yours in `~/.claude/skills` and `~/.claude/agents`, nothing else under `~/.claude`; claude.ai's and a plugin's are
read-only, since their sync rewrites them. Your own editor is on ···.

**Agents** — the switch in Skills' head — lists the custom agents a chat can run as or hand work to, grouped as the
skills are: the project's (`.claude/agents`, from its folder up), yours (`~/.claude/agents`), your plugins', and
Claude Code's own as your chats name them; a name another takes is struck through, and a deny rule or a folder's
default agent is said on its row. An agent's page has its description, its line as the model is told it, its prompt
and its facts (tools, model, effort, colour, the skills it preloads, where it lives), every run per chat with its
tokens and time, and the runs at work now — a click opens that agent's tab beside its chat. **Edit** works as for a
skill. **New agent** is described (a chat writes it), learnt from a chat (*Make an agent from it…* on a card's menu),
or blank; a copy into a project the board makes itself, a copy home is a chat you watch. **Cost** is what the agents'
listing costs each folder; **Gallery**, the marketplaces' plugins. The launcher, and ⌥⌘K after a `/`, find an agent
as they find a skill. The book on the rail opens the tab you used last.

## Loops

⌥⌘Z (the circling arrow on the rail) is where Claude keeps at something: until a goal is reached, or on a clock. It
opens on **everything under way**, by what each thing needs: asks you, at work, waits on someone else, done, left
alone.

**＋** asks what the loop should keep doing. Say it in your words, or start from a template and fill its blank (⇥ goes
to the next). ⏎ and Claude reads it and says what it understood: the goal, what it looks at, what each round does,
what it asks you, what it never does, when it ends. ⏎ again starts it; **Try one round** works once and leaves the loop
off; **Edit by hand** shows its fields. When something is missing, such as which of two people, it asks. The templates:

| Template | What it keeps doing | What it asks |
|---|---|---|
| One PR until it's ready | reviews it, then again when its author pushes or answers | before it posts, and when it's ready to approve (or as you set it, below) |
| Every PR in a repo | the same for each open PR but yours; a draft once it is up | the same |
| PRs sent on Slack | the same for each PR the people or channels you name send, from now on | the same |
| Env branches on master | rebases the repo's environment branches at your time, and watches their builds | when it settled a conflict by judgement, or a branch looks abandoned. A clean rebase it pushes itself |
| Error channel triage | once a day, reads the channel's new errors and the code, and ranks what to fix | before it starts a fix or makes a ticket |
| Chase a review | asks for the review on Slack, and nudges till it lands | before the first message; the nudges are the ones you approved |
| My PRs until they merge | red CI, conflicts and what reviewers asked for, fixed in the PR's own worktree | before every push; it answers no reviewer |
| Slack threads that need me | looks into what people ask you, and drafts the answer | before it sends |

A loop works in rounds, one chat a PR, branch or thread through all of them, and those chats stay off the list. When
it has a question, one row stands over the chat list, however many questions it has; Home, the rail's dot and the
Dock's count say it too. Answer where you read it: the exact text is there, each point to edit or drop, then a button,
or your own words instead. Nothing is posted, sent or pushed before that, but for the two in the table — a clean
environment rebase, and a nudge you approved — and a review you let go on alone. A review's **Asks you** is yours to set,
in its **Edit** or in the sentence: before it posts (the default); only before it approves, its reviews and replies
posted as written the moment a round ends; or only when it needs you, approving too. A post GitHub refuses is a
question again. No loop ever merges. Those limits hold outside the prompt: a round has a
`gh` that only reads and a `git` with nowhere to push, and the board does what you press, or let it do. What you drop and say, it notes under **What it remembers**, which you can edit; every round reads it first. A
thing's name opens its rounds and its chat; in the app, **Open it on GitHub** puts the PR on a tab beside the loop's
page, as a chat's PR opens — esc or the first tab is the loop again, ⌘W closes it.

A chat can become a loop: **Keep going until it's ready** in its header's menu (⌥⌘L has it too), and a chat begun with
"review" and a PR's link offers it under its header. The loop goes on in that same chat, as soon as its turn ends.

**On a clock.** A loop in a chat — a `/loop`, a cron, a monitor — runs while that claude runs and goes with it; the
board's run while no chat does, and hand you a result only when there is one. Three come with it, off until you switch
one on, and cost no tokens:
**Morning catch** (weekdays 08:45: what merged overnight, the PRs at your move, the chats asking you, how much of the
week's plan is left), **Stale sweep** (Fridays 17:00: worktrees whose work landed, merged branches untouched for two
weeks, shells idle for days — a button each, nothing goes on its own) and **Asking while you're out** (a chat that has
waited on you a quarter of an hour while the Mac sat idle: one more notification). Each row says its trigger in words
(the cron in its tip), when it runs next, its last fourteen runs (green found something, red failed, grey found
nothing) and a switch.

**＋**, then **Edit by hand** writes one as a sentence of menus: *When it is a weekday, 09:00, in widgets, a claude
reads and reports, and leaves it on Home*. It can be a command, a claude that only reads, or a claude that fixes things
in a fresh worktree of its own (never your checkout, never a push); what the claude is told is under it, what it costs
and risks beside it, and **Run it once now**. Its page has **Run now**, **Pause**, **Edit**, **Delete** and its runs:
what each found, and for a claude's, the transcript, the diff and **Continue in a drawer**. A run that found something
lands where its loop says: on Home (a block, put away by its ×), as a question to you, as a card, or only in its
history. One the Mac slept through runs once when it wakes, and says it ran late.

Claude's loops hold in the quiet hours and once the week's plan is mostly used (Settings › Loops); a time you set
inside the quiet hours still runs. Each loop also runs at most so many times a day — Settings' number, or its own in
its **Edit** — and the next waits for tomorrow; what you answer still goes. Loops live in the setup file (`loops`); what they did, in the board's state folder.

## The rail, the list's bar and the properties

- 🧭 **The rail** — a slim column at the window's left: the fish on top is Home (⌥⌘0; amber and
  belly-up while the board has lost its server), Chats (every chat of every project; from Home, back to the chat you left), PRs while a chat holds an open one of
  yours (⌥⌘Y: every PR of yours where the chats are listed, by what each needs), Skills (⌥⌘A), Loops (⌥⌘Z, a dot when a run
  waits on you) and Find (⌥⌘K); your saved views, each a button of its initials (right-click to remove one); the switches for Space
  (⌥⌘X, available after you enable it in Settings › Space) and the chat list (⌥⌘B); at its foot the launcher (⌥⌘L) and the settings (⌘,).
- 🔖 **The list's bar** — atop the list: its name (*Chats*, or a saved view's) and how many chats it holds; what
  narrows it, a chip each with its × — the project (a click picks another, as ⌥⌘P), a filter, a person on the chats'
  PRs; **+ Filter**, a menu of the project picker, the filters (*New replies*, *Pinned only*) and the people on the PRs
  in view (the status bar's faces too); **Save view**, which keeps the chips under a name as a button on the rail; **Display**, how a chat is drawn
  — the card size, *Same height*, *Its words on one line*, *Larger when a chat needs you*, and which parts a card
  shows; and **＋**, a new chat in the project in view (⌥⌘N).
- 🗂️ **Every PR, by what it needs** — ⌥⌘Y, or the PR mark on the rail (there while a chat holds an open PR of yours),
  puts every PR of yours where the chats are listed: the ones you wrote, reviewed or are asked to review, each once,
  on the chat it lives on. A lane a step — *Reply*, *Fix*, *Review*, *Merge*, *Waiting*, then *Drafts* and the ones
  merged or closed in the last day, folded; a click on a lane's head folds it. A stack is one block, in the lane of
  its lowest layer with work for you. Each row has the badges the properties show and its home chat's colour, icon
  and title: the row opens that chat with the PR on a tab beside it, the badge the chat alone, and the PRs stay where
  they are while you work through them. It lists the PRs your chats hold, not everything GitHub has.
- 📋 **The properties** — a column at the open chat's right: its status, whether it is pinned and its place
  (*Pinned · 2nd of 4*), project, folder, branch, model, where it runs, when it started and its last word; its
  checklist; its PRs by what each needs — Reply, Fix, Review, Merge, Waiting, Drafts, the done folded —, a stack as
  one block where its lowest layer with work for you sits, each row with what stands where in short words
  (`2 threads wait on you`, `× CI`, `approved · sam`, `conflicts`, `stack 2/4`), a ⋯ with its timeline, its diff, its
  branch in the editor, a new chat on it, the round let go and *Ask Claude*, and on a PR that is ready **Merge…**,
  which types `gh pr merge` into the chat's shell and runs nothing; its tickets, agents, the skills it used and what runs
  behind the turn. Status, Pin, Project, Folder, Branch and Runs are menus: done, snooze, mute; pin, unpin or move it
  among the pinned; this project alone or every one, pin the project, another; the folder in your editor, a zsh there,
  its path copied; the branch's changes, its name copied; the drawer, a take-over or a resume (⌥⌘C). The switch at
  the right end of the chat's header, over the column, puts it away and brings it back (⌥⌘F); in a window too narrow
  for the column it lays it over the chat's right side, till a click elsewhere.

## Make it yours

Every look is in Settings › Appearance and Chat list (⌘,) — the list bar's Display has the card's — or a key: the
chat list hidden and the chat the whole width (⌥⌘B, or the list's switch on the rail). The board defaults to
Graphite, in a dark half and a light one, and *Appearance* — Auto (following macOS), Dark or Light — picks the half.
Turn on *Monokai* for Classic in dark mode and Pro Light in light mode.
The board lays the chat in a frame — the window, the list, the rail and the status bar — a step apart from it, and *Dark
frame* makes that frame the dark half round a light chat. *Accent* and *Ground* put colours of yours on it, in both
halves at once: the accent fitted to read in each, the ground a tint over the greys, each as light or as dark as it
was; *Reset* gives back Graphite's own. Your projects keep the colours you gave them, and the small text reads at
4.5:1 or better, whatever colours you pick. The board is a Mac window: the rail, the chats a sidebar of rows, the open
chat, and its properties at its right. Each row names its project beside a square of its colour. Narrow the list to
one project (⌥⌘P, + Filter's *Project…*, the properties' Project, or a card's right-click menu) and the list's bar
says it in a chip, its × letting go; opening a chat from another project lets go too.
The projects you go to most can be pinned: *Pin project <name>* in a card's right-click menu, beside the chat's own
*Pin this chat*, in the properties' Pin and Project menus and in ⌥⌘L, or *pin* beside a name in ⌥⌘P (on the
selected row). A pinned project leads ⌥⌘P's and ⌥⌘N's lists, in the order you pinned them, says *pinned* there, and
stays listed with no chat on the board; the same places unpin it.

## Chat with the people you share it with

An optional chat between boards — off until you turn it on. One chat, with no rooms: it lives in a **private GitHub
repo**, as one issue whose comments are the messages, and every board reads it with its own `gh` login, so there is no
server to run and a Mac that slept catches up when it wakes.

- **Starting it** (whoever owns it): Settings › Chat › *A new chat* comes filled in — the newest GitHub organization
  you own and `chat` (your account if you own none) — and *Make it* makes it. The board makes the repo private and
  its one issue, *Chat* (labelled `room`). A free GitHub organization is the best home: there its
  members can be readers only — on a personal account every collaborator can also push and delete anyone's messages.
- **Inviting**: the chat's **People** (the two heads in its panel, the owner's alone) suggests the people of your chats'
  PRs, most often first, and takes any GitHub login. Only the repo's admin invites, cancels an invitation or removes
  someone — GitHub refuses it from anyone else's board too.
- **Joining**: an invitation shows as *invited* in the status bar and in Settings › Chat, with *Join*; GitHub mails it
  too. A chat you're already in is listed under *Your chats*, with *Use*; any other by its repo, which the board checks
  with GitHub first. A chat set up whose repo you can't read (not made yet, renamed, access gone) shows with *Forget
  it* above the same choices.
- **Using it**: *chat* in the status bar opens the panel (its count is what you haven't read); ⏎ sends, ⇧⏎ is a new
  line, Esc closes. Markdown works and links open in your browser. A message from someone else while the panel isn't in
  front of you is a notification. ··· has the chat on GitHub, its settings, and leaving.
- **Pictures and GIFs**: the picture beside the box picks some, or paste one (a screenshot copied with ⌃⇧⌘4), or drop
  it on the panel — in the app, a file from the Finder goes to the chat while its box has the keys. Each goes up to
  GitHub at once and waits over the box (× takes one back); ⏎ sends them with your words. A picture someone dropped on
  the chat's page on GitHub shows too, and so does a link to a GIF on Giphy, Tenor or Imgur; a click shows one large.
  With *Reduce motion* on, a GIF stays still until the pointer is on it. GitHub takes a picture only from someone who
  can write where it goes, and members only read the chat: the owner's board makes a private `<chat>-files` repo beside
  it, keeps everyone in the chat a writer there, and each member's board joins it by itself.
- **Editing**: under the pointer your message has a pencil, or press ↑ in an empty box for your last one; its words go
  back in the box (its pictures stay), ⏎ saves and Esc cancels. Only your own, and not a poll.
- **Emoji and reactions**: the smile beside the box opens a picker you can search; or type `:` and a name (`:tad`) for
  suggestions, ⇥ or ⏎ to take one — a name closed with its colon (`:tada:`) turns into its emoji as you type. GitHub's
  `:shortcodes:` show as emoji. Under a message, its reactions — GitHub's eight —, who gave each on hover; click one to
  add or take back yours, or the message's own React button for the rest.
- **Polls**: the bar chart beside the box asks a question with two to eight answers — one answer each, or *Several
  each*. Everyone's votes show under each answer, by name; a click votes, another answer moves your vote, the same one
  again takes it back. *Lunch* fills it in with your lunch places and *Not today*. A vote is a reaction on GitHub —
  the poll's message there says which reaction is which answer —, so a vote given there counts too.

The board turns off GitHub's own emails about the chat's repo for you (its notifications, *ignored*) — otherwise every
message would mail everyone. What anyone says stays in their message: nothing from the chat is ever typed into a
terminal or handed to Claude.

## Lunch

An optional reminder that it's lunch time, and the day's menus of the places you go — off until Settings › Lunch
turns it on. Give it a time (the reminder's), the days, and each place with its Instagram account.

- **Before lunch**, through the morning, the board reads each place's menu: its posts as anyone sees them — a week's
  card, a month's dishes, a closure. A Slack channel where colleagues post the menus as screenshots is read too, if you
  name one. Claude reads each picture once, on your plan (*Read by*: Haiku unless you pick Sonnet).
- **⌥⌘M** shows them on a chalkboard, any time; home shows it too until lunch. A place's name opens its Instagram in
  your browser. *Read again* reads them now. With the chat on, *Ask the chat* asks who's going, and where, as a poll.
- **At lunch time** a sign drops into the status bar's lane over the fish — *LUNCH* — and the day's dishes scroll under
  it; a click on either is the chalkboard. A notification comes with *Menus · Going · In 15 minutes*.
- **Going**: the sign says *ENJOY* and the fish swims off the bar. Lock the Mac and it reads *BACK SOON*; come back
  (ten minutes on, at least) and the fish swims in fed, burps, and the sign says how long you were out.

Most places post the day's menu only as a story, and Instagram shows a story to no one logged out: the board never logs
in, so a story reaches it through the Slack channel, as a colleague's screenshot. A place whose story went up says so.

## Music

A remote for what you listen to, off until Settings › Music has a source. The music plays where it always did — Spotify's
app, a speaker, a browser —; the board shows it and has its buttons: in the status bar, under the chat list, or only when
**⌥⌘Q** calls it (pressed again, it plays or pauses). It can lower the volume, or pause, while a chat asks you.

- **Spotify** wants an app of your own: on its [dashboard](https://developer.spotify.com/dashboard), *Create app*, *Web
  API* ticked, the redirect URI `http://127.0.0.1:7333/callback`; its client ID goes in Settings › Music, then *Sign in…*.
  Playing, pausing and skipping want Premium.
- **Shuffle and repeat** are either side of the buttons, for Spotify: repeat goes from off to the whole list, to this song.
- **The player's card has three tabs**, for Spotify. *Library*: Liked songs, what you played lately, saved albums, your
  playlists; the card comes up on it while nothing is queued. *Up next*: a click on a song skips to it. *Search*: songs,
  artists, albums, playlists. A click on a playlist, an album or an artist plays it, the arrow at its end opens it.
  *Albums* itself plays one of yours at random or, with shuffle on, songs from them at random. A click on a song plays
  it and the list goes on from there; **+** adds it to the queue; ··· or a right-click has the rest. The picture under
  the pointer says what a click does: on what plays already, it pauses, then goes on. The artist's and the album's names
  under the title open theirs, and the heart saves the song. Drag the card's top edge to make it taller or shorter; a
  double-click there puts it back. Signed in before there was a Library tab, you sign in once more there.
- **⌥⌘L, then `*`** and a few words finds a song from anywhere: ⏎ plays it, ⌥⏎ adds it to the queue, → opens an artist, an
  album or a playlist. `*` alone lists your playlists.
- **YouTube Music** has no API: the board drives the player already playing it, with no search, queue or library.

Spotify gives an app of one's own the songs of your own playlists only: one of somebody else's plays, unlisted.

## Your Tesla

Its battery on the status bar, its state on a card, and the controls you let it have — nothing of it shows until Settings
› Tesla is set up, and the switch at its top takes all of it away again.

- **On the status bar**, left of the machine's meters, all of it or what you leave ticked: Tesla's logo, its name, the battery, its %, the range,
  the cabin's temperature, the one outside, what it is doing (charging and to what, asleep, on the road, unlocked). Tick them in
  Settings › Tesla or from a right-click on it. The battery and its % have Tesla's colours:
  green while it charges, with a ⚡ after them, else the text's own (white on a dark theme; grey asleep), yellow from 20% down
  and red under 10%.
- **A click on it is the card**, made like the plan usage's panel: what the car is doing and where, the battery with its
  limit, the temperature inside with a tick for the one outside (blue is cold, green mild, orange hot), and when that was true.
  What is open is said too — a door, a trunk, the windows —, and a tyre low. ↻ asks again.
- **Asleep, the card says for how long**, near enough: since the car was last known to be up. It measures nothing then, so the
  battery and the temperatures are the last ones, in grey, with when they were read. Click *Asleep* — on the card, or the word on
  the status bar — to wake it and have fresh numbers. It asks you first, as a wake is 2¢ and takes up to a minute.
- **Its controls** are the card's buttons, each with how it stands: the climate, the charge, the windows, the doors. A click
  changes it: shut windows are vented, as from Tesla's app, open ones closed, never on the road. One whose mark has no disc has nothing to
  press: the charge unplugged, say. With the climate on, − and + set its temperature; the charge limit is the mark on the battery,
  dragged. In Settings › Tesla each has a switch with three stops: *Hidden*, *Shown* — it only says how things stand —
  and *Usable*. The windows are only shown to begin with. **Unlocking is off until you turn it on** there; then a click on the locked doors asks first, and
  never works on the road.
- **⌥⌘H, or the line mark at the card's foot**, is its last day, week or month: the battery, every drive — how far, what it
  took of the battery, its Wh/km — and every charge. A drive the board did not see on the road is told by what it left: *by 13:24*
  is when it was parked again, and short ones close together can be one. The Wh/km come once the board has seen a charge of 4 kWh
  or more. *Commands* is every command this board sent, and why one was not done. What your phone did is not there.
- **No answer is not a no.** When the answer to a command is lost on its way, the board says it may have been done, does not
  send it again, and reads the car a moment later. Till the car has said so itself, a lock or a window reads *Asked to lock*.
- **Its units are the car's own**, as its screen has them: km or miles, °C or °F, the history with them. On the status bar
  the range has its unit, a temperature its ° alone.
- **It can tell you** when it is charged, when charging stopped early, when the battery is low (below a % of
  yours) and when it was left open or unlocked away from home (after minutes of yours).

**It never keeps the car awake.** With the board open it asks Tesla what the car said last every 10 minutes, with it
shut every 30, and the car itself only while it charges (5) or drives (2): all four are yours to change, under *Reading it*. Up
anyway, it is asked once more when somebody is in it or range is gone, so a drive gets its km. A control pressed on a sleeping car asks before it wakes it.

**What it costs**: Tesla charges your app for calls — 500 readings are a dollar, a wake is 2¢ — and gives you $10 a
month of them for free. The board counts them, shows the month as a short bar at the card's foot and in Settings › Tesla, and slows itself
rather than pass what you set there. Under the intervals is what they come to a month, as you type: an estimate, for a day with
the board open 12 hours, an hour of driving and one of charging. What you press comes on top.

**Setting it up** takes an app of your own at Tesla, free to make. Settings › Tesla goes through it in four steps, and a
fifth you can skip, each folding as it is done and the next one opening; all done they are one row, *Connected to Tesla*. A
click on it, or its chevron, shows them again; they fold by themselves as you leave the pane.

1. **A key, and a web address for it.** *Make it* makes a key pair. *Copy the public half* is what you publish at
   `https://<your address>/.well-known/appspecific/com.tesla.3p.public-key.pem` (below, if you have no site). *Look* says
   whether it is there.
2. **An app at Tesla**, made at [developer.tesla.com](https://developer.tesla.com/en_US/dashboard). The step has every
   field of its form, with a copy of what goes there:

   | In the form | What goes there | What it is |
   |---|---|---|
   | Application name | a name of yours, without *Tesla* in it | |
   | Description | at most 150 characters | |
   | Grant type | Authorization Code and Machine-to-Machine | the first signs you in, the second registers the app |
   | Allowed origin | `https://<your address>` | the app's own address on the web, where Tesla reads the public key: https, no path, no *tesla* in it |
   | Allowed redirect URI | `http://localhost:7334/callback` | the callback: where Tesla sends your browser once you have signed in — this computer, so exactly that |
   | Allowed returned URL | nothing | where Tesla's permissions page could send you back to: not used |
   | Scopes | Vehicle Information; Location, Commands and Charging Management if you want them | its state; where it is, its controls, its charging |
3. **What Tesla gave you**: your region, the app's client ID and its secret.
4. **Register it, and sign in**: *Register*, once; then *Sign in…*, on Tesla's own page, from a browser on the computer the
   board runs on.

5. **Its controls, if you want them here**: open the step's link on the phone with your Tesla app and say yes, which adds the
   board's key to the car, then *Look again*. Skip it and the board only shows the car: the controls' switches stay off, with
   *Add it…* above them for when you change your mind.

**With no site of your own**, a Cloudflare Worker on its free plan is enough. Its address is
`https://<its name>.<your account>.workers.dev`, so leave *tesla* out of the name. Its code is this: step 1's *this code*
copies it with your public key in it. It has to stay up: Tesla wants the key there for as long as you use it.

```js
const KEY = `-----BEGIN PUBLIC KEY-----
…
-----END PUBLIC KEY-----
`;

export default {
  fetch(request) {
    const { pathname } = new URL(request.url);

    if (pathname !== '/.well-known/appspecific/com.tesla.3p.public-key.pem') return new Response('', { status: 404 });
    return new Response(KEY, { headers: { 'content-type': 'application/x-pem-file' } });
  },
};
```

The public key is no secret: it only lets others check what your board signed. The private one never goes there.

The secret, the sign-in and the private key are files only you can read, beside the state file. Where the car is and its
VIN never reach the page; *home* is one place kept on your computer. Its history — the battery and its range, the
km, the temperatures, the charger's power, the tyres, the software, never where it was — and the commands go in `db/board.db`,
a year of them, and go when you sign out.

## Your desk

If your office books its desks in Eden, the board can book yours. Eden has no way in for an app like this one, so the
board signs in as its own web app does — with your session from it. Settings › Eden: sign in at customers.eden.io, open
the browser's developer tools › Application › Cookies, and paste the value of `_eden_session_production` there. It is
kept in the board's state folder, readable by you alone, and goes to Eden only; Eden renews it as the board asks, so it
lasts while the board runs. *Sign out* forgets it.

- **The status bar** says your desk today, or the next office day you have none for, in amber, with how few are left.
- **A click on it** is the card, open on today: the next five office days, each one's desk and how full the office
  is, and the day picked on a map of its floor — Eden's plan, a face at every desk taken (who sits there, under the
  pointer), a green dot at every desk free. A day with no desk of yours has your usual one picked if it is free — the
  desk you book most; a click on another dot picks that one, *Book* books it, for the whole day, in Eden — the day's
  date on the button. A day with a desk has *Cancel*, which asks once more, and still lets you pick a free dot:
  *Switch* moves your booking there in one step, so the day is never without a desk (*Keep*, or your own seat, puts
  it back). ← → walk the days; the arrows at the map's
  corner make it larger. Every booking and cancel is real.
- **Book for me** (Settings › Eden, off at first) books each office day the minute Eden opens it, from your desks in
  order — your usual ones till you change it — then, if you say so, any desk on your floor. **Keep trying** watches a
  day none was free and books the first to free up, and on a day it had to settle switches you to a better desk as one
  frees, in one step. The card marks the days it booked *auto*; the clock at its foot opens **What the board did**, a panel of
  its own: what it will book next, the days it watches (*Stop*), and all it did, by day, each booking with *Undo*. On
  any day you can *Watch for a desk* yourself. Switching desks yourself ends the watch on that day, and *Stop* also keeps
  *Book for me* off it. Both are for the account you switched them on with. A day that had a desk of yours, booked by the board or by you, here or in Eden, is never
  booked again by it: let one go and it stays let go.
- **Not going**, under any day in the card: with a desk of yours it lets it go (asked once more, as *Cancel*); either way
  the day says *not going*, and nothing books it, watches it, turns the bar amber or reminds you of it, till *I'm going*
  or a desk you book there.
- **Settings › Eden**: the office (till you pick one, the one you book most), its days, your floor — the map opens
  on it unless your desk that day is on another, and offers your usual desks there — and *Remind me*, a notification
  at that hour the day before an office day you have no desk for, once. *On the bar* shows how the bar reads, then
  sets it — also from a right-click on it: your desk or the icon alone, today's or the next office day's, its day and
  its floor, a day without a desk in amber, and how many are left.

An Eden session is your account for as long as it lasts: treat it as a password. Eden can change its web app at any
time; a board that stops reading it says so on the card.

## Your days off, from BambooHR

If your company keeps its time off in BambooHR, the board can say how many days you have left, help you plan them, and
keep your desk in step. BambooHR keeps its API keys for some, so the
board signs in as your browser does — with your session from it. Settings › BambooHR: your company's name there (what
comes before `.bamboohr.com`), and the session: signed in to BambooHR, press F12 › *Network*, reload the page, click the
first request, and copy the whole value of *Cookie* under *Request Headers*. It is kept in the board's state folder,
readable by you alone, and goes to your company's address only. *Sign out* forgets it. When BambooHR ends the session
the bar says *sign in*: paste a new one.

- **The status bar** says what you have left, or that you are off today, and a ring while a request waits for its
  answer.
- **A click on it** is the card: your balance, when you are next off, and the days coming up — press one for what it
  is. Days booked for next year are said apart, not taken off this year's. Where the board cannot tell whether the balance has the days booked ahead in it, the card says so rather than guess.
- ***Plan days off*** opens a calendar: press the first day, then the last, or keep just the one, whole or half.
  Weekends and holidays are left out, and it says what you would have left, which desks you have booked then and who
  else is out. Till you allow asking from here, *Open BambooHR* is where you ask.
- ***Ask from here*** (Settings › BambooHR, off at first) sends the request from the card, with a note if you want one,
  and cancels one at a second press. Both are real, and go to whoever approves your time off.
- **Your desk in Eden** knows your days off: an approved day, or a company holiday (your country's, where its name says which), is never booked, watched or reminded
  of. Desks you had there already are asked about on the desk's card — *Keep*, or let them go — or let go for you, if you say so in *Desks already booked*. A desk kept changes nothing else: you are still off. *I'm coming in* makes it an office day again. A day off cancelled offers you the desk again, if one of yours is free, and books nothing by itself. Part of a day off, or one still waiting, keeps its desk.
- **Settings › BambooHR** also has the balance to show, a notification when a request is answered (the days and the
  answer, nothing else), a yearly reminder to check your balance, on the day you pick, and whether to show who is out.

A session is your account for as long as it lasts: treat it as a password.

## Shoutouts on Nectar

If your company thanks people with Nectar's shoutouts — points each month to give, a value, a line of why — the board
can give yours, and say what came to you. Nectar has no way in for one person's app, so the board signs in as its own
web page does — with your token from it. Settings › Nectar: sign in at app.nectarhr.com, open the browser's developer
tools › Application › Cookies, and paste the value of `a_nectar` there. It is kept in the board's state folder, readable
by you alone, and goes to Nectar only; the board renews it now and then, as Nectar's page does. *Sign out* forgets it.

- **The status bar** says the points you have left to give this month — in amber in its last three days, as Nectar
  takes back on the 1st what is left; green a minute when someone shouts you out, with a dot till you look.
- **A click on it** is the card. *Give*: who (the people on your chats' PRs are under it — matched to Nectar by the name
  on their GitHub profile; *Tip* brings one in, *Pick…* settles a guess, *Find…* or the box finds anyone by name), the
  points (each person gets them all), one of the company's values, and why — Claude drafts it from what they did on
  which PR, yours to change. *Nectar gets* shows the shoutout as Nectar will read it; ⏎ or *Send* sends it, public at
  once unless your company approves them first. Should Nectar's own check doubt one, the card says why and sends it only
  at *Send anyway*. When no answer comes, the board looks for it on Nectar and never sends it a second time by itself:
  one that may have gone, or that you sent a moment ago, goes again only at *Send it again*. *Undo* deletes it, points
  back, for a day; one whose answer never came is undone on Nectar. *Received*: the shoutouts to you, *Thank back*, and what
  you have to redeem.
- **A face** in the status bar's people, right-clicked, offers a shoutout to them; ⌥⌘L has *Nectar — give a shoutout*.
- **Settings › Nectar**: on the bar or not, a shoutout's usual points and value, Claude's drafts, the two notifications
  (a shoutout to you; points about to go, once a month), and the people matched — each one's Nectar self, or *Not on
  Nectar*. A guess is never sent to till you pick.

Every shoutout sent is real, and public. A Nectar token is your account for as long as it lasts: treat it as a
password. Nectar can change its web page at any time; a board that stops reading it says so on the card.

## Keys

| Key | Does |
|---|---|
| ⌥⌘K | find any chat; typed, done chats too, and a PR's link or a ticket's key finds every chat that names it; `/`, the box's Skills or ⇥ a skill or agent instead |
| ⌥⌘N · ⌥⌘O | new chat · new chat in your ⌥⌘O project |
| ⌥⌘P | pick a project, twice for every project and back; *pin* on a row pins it |
| ⌥⌘↑ ⌥⌘↓ | previous · next chat |
| ⌥⌘I · ⌥⌘⇧↑ ⌥⌘⇧↓ | pin this chat or unpin it · its card a place up or down among the pinned |
| ⌥⌘U · ⌥⌘S | the pinned only, in your order (the list bar's pin, + Filter's *Pinned only*), and back · snooze this chat |
| ⌥⌘C | this chat's Claude, in its drawer |
| ⌥⌘T · ⌥⌘E · ⌥⌘G | a shell · the in-app editor (VS Code Web or vim) · the PR |
| ⌥⌘V | the chat's folder in the external editor (VS Code or Zed), its own window |
| ⌘T · ⌘W | a new tab — a shell, or a page from a page · close the tab you are in (VS Code Web's editors first, as in VS Code) |
| ⌘2 · ⌘0 | split · only the pane you are in |
| ⇧⌘⏎ | the pane you are in fills the column, and back |
| ⌥⌘B | hide the chat list, and show it again (the rail's list switch too) |
| ⌥⌘F | the open chat's properties, shown or hidden (the switch at the header's right end too); in a narrow window, over the chat |
| ⌥⌘L | the launcher: chats, projects, skills, PRs, tickets, actions, switches, `*` music |
| ⌥⌘D · ⌥⌘J | this chat's changes · its timeline, the chat and its PRs in one order: a lane per stack or loose PR, a chip per PR with its step (the ones with nothing to do folded into one, a menu of links), and at its foot what is needed now, a line a step |
| ⌥⌘0 | home: what wants you, and why |
| ⌥⌘A | Skills, in the chat list's place: every skill your chats can reach, by where it lives · its page, its state here, the chats that used it · Cost, Gallery, ＋ a new one · the Agents tab beside it, the same for agents · esc or again, back to the chat |
| ⌥⌘Y | PRs, in the chat list's place, the open chat staying beside them: every PR of yours the chats hold, a lane a step — Reply, Fix, Review, Merge, Waiting, then Drafts and the ones done in the last day, folded · a stack one block · a row opens its home chat with the PR on a tab beside it, its chat's badge the chat alone · again, back to the chats |
| ⌥⌘Z | Loops, in the chat list's place: everything under way, what asks you first · a loop's page: its goal, its questions, what it works on, what it remembers · those on a clock and the chats' wake-ups and crons · ＋ a new one, said in your words · esc or again, back to the chat |
| ⌥⌘X | Enable Space in Settings › Space first. Turning it off closes Space and disables its controls and shortcut. Space (experimental), in the chat list's place: every chat as a node of its agents, filtered by state · ★ in a node's corner (or F) puts it first, with its own chip on top · ✓ in its other corner (or D) ticks it done · a pill on its edge counts its open PRs, pointed at their list, a click opens one beside the chat · ⌘F finds a chat by title, folder, agents or PRs · a node asking you has a pill: its question and answers open from it, a number or a click answers · right-click a node for the card's menu · its title, pointed at, its chat's card · a quiet one fades, its age beside its folder · tied chats joined by a line · State, Project or Last word on top lays the nodes out · in ⌘F, `is:ready`, `pr:changes`, `@security`, `#storefront` are filters · the arrows go by the grid · ⇧-click or ⇧-arrows choose several, a bar ticks, stars or mutes them · the pointer on an agent shows its card · the rail's switch over the list's, and Settings › Space's · there too the sky, its falling stars, planets and comets, the card, the pods · a click opens the chat on the right, its × closes it · ⌘+ ⌘− zoom the nodes · ⌥⌘B, or a project picked (⌥⌘P), back to the list |
| ⌥⌘M | lunch: today's menus, on a chalkboard |
| ⌥⌘H | your Tesla: its battery's last days, the commands sent to it |
| ⌥⌘R · ⌘R | reload the board · reload the page on its tab (VS Code Web keeps its own ⌘R) |

`?` (or *Keyboard shortcuts* in Settings) lists the rest, grouped. A right-click on a card or a PR's square has what ⌥-click and a
double-click do — rename, tick done, delete from the board, take a PR off, its icon and colour — and the launcher has the same for the open
chat.

<p align="center"><img src="shots/launcher-dark.webp" alt="⌥⌘L, the launcher: chats, projects, a new chat, PRs, every switch, settings, keys" width="560"></p>

## Install in full

**You need** macOS 13 or later, the Xcode Command Line Tools (`xcode-select --install`), Node ≥ 22.13 (`brew install node`,
or mise, nvm, asdf) and Claude Code, signed in. Install from the shell you use every day — the server takes its `PATH`
and its `node`, which is how it finds `claude`, `gh` and the rest (the commands are the [README's](../README.md#-install):
`make install`, or its parts — `make server` the packages and the login agent, `make app` the app).

**The board has a key**: only a page that holds it reads your chats or types into a terminal — a container, another
account or anything else that reaches the port gets nothing. The app has it; a browser gets it once, from
`scripts/launchd.sh open` or the button on the page that asks for it, and keeps it.

**On first open** the board asks where your repos live, its guess from your chats already filled in, then shows you
round its main parts — Skip it, or take it again later from Settings, ⌥⌘L or home; macOS asks to let `security` read
the *Claude Code-credentials* keychain item (your plan usage — *Always Allow*), and the app to show notifications.

**Optional** — each adds one thing:

| | Adds | Install |
|---|---|---|
| [GitHub CLI](https://cli.github.com), signed in | PRs — their state, CI, who's on them and whose move — and cloning repos | `brew install gh && gh auth login` |
| VS Code | ⌥⌘E (VS Code Web beside the chat) and file links | [code.visualstudio.com](https://code.visualstudio.com) |
| [Zed](https://zed.dev) | file links in Zed instead (Settings › General) | none: picking it installs it |
| [Task](https://taskfile.dev) | new chats in folders whose Taskfile starts Claude (folders Claude Code trusts) | `brew install go-task` |

**Updating**: the board follows **releases** (Settings › Updates › Follow): the status bar says *0.2 is out*, Settings
shows what it brings, and What's new shows the notes once you have it (⌥⌘L › Release notes, again). *Every commit*
follows `main` as it lands instead. Click the status bar's word and it takes what came — a fast-forward that leaves
your own changes as they are — and restarts only what changed: the packages, the server (your chats stay open),
the page, the app. When a file you changed is one the commits change too, or your branch has commits of its own,
Settings › Updates & access says so, with the command that clears the way under Details. *Update automatically* pulls on its own once you've left the
board be for two minutes, and never while a file is changed here. **Only signed commits are taken**: the newest one
must be signed by a key in `.github/allowed_signers`, as your checkout has it — anything else is said (*not signed*)
and left, *Update now* too. **From a terminal**, `make update` in the checkout is *Update now*: the same checks and
restarts, each step said as it comes, the server's restart and the app's rebuild waited out, and why not when it takes
nothing, with what clears the way. With no board answering it pulls nothing. By hand — any tip, signed or not:
`git pull --ff-only && npm ci && scripts/launchd.sh restart` — the board's page follows —, and `mac/build.sh install`
when `mac/` changed. A pull by hand without the restart leaves the server on its
old code under the new page: the status bar says *the server is behind · restart*, and a click restarts it. Settings
saying *Not a git checkout* while you run the board from your clone is the app's own server holding the port: quit and
reopen peixAIrada and the login agent takes it (since 2026-11-25 the app hands it over by itself). Still saying it, a
board from before 2026-11-25 installed from a path typed in another case than the disk's: the pull by hand above, once. After
switching Node versions, or installing a CLI outside the `PATH` you installed with, run the last two install lines
again.

**A rewritten history** (November 2026): `main` was rewritten once — every commit made again and signed, the files as
they were. A board updated since 2026-11-06 follows it by itself (*History rewritten* · *Update now*). One older says
*diverged* and stops updating; **don't take its `git pull --rebase` hint**, which replays the old commits over the new
ones. Instead, once, in the checkout:

```sh
git fetch origin
# commits of your own the move would drop — normally none:
git rev-list origin/main..HEAD | grep -vxFf <(git show origin/main:.github/rewritten | grep -E '^[0-9a-f]{40}$')
git reset --keep origin/main   # onto the new history, your uncommitted changes kept
npm ci
scripts/launchd.sh restart     # the server first…
mac/build.sh install           # …then the app
```

A commit the second line names is yours: `git branch my-work` before the reset, `git cherry-pick <commit>…` after it.
`git reset --keep` refusing (*not uptodate*) is a change of yours in a file the new history changes too: commit or
stash it first. From then on Settings › Updates says *Up to date* and the updates come as before.

**Removing**: `scripts/launchd.sh uninstall`, then delete `/Applications/peixAIrada.app` — and `~/.config/peixairada`
and `~/Library/Application Support/peixAIrada` to forget your setup and the board's state.

## Settings and setup

**Something wrong?** Settings › About has *Copy details*: the version, macOS and the shape of the window, for a report, and shown as it is copied.
No chat, path or address goes with it.

**Settings** — ⌘, or the cog at the rail's foot — is a sidebar of sections with a search box on top (type *dark*, *zoom*
or *key* to find a setting wherever it is):

- **General** — notifications and sounds, which editor a file path opens in, and (in the app) which full screen ⌃⌘F is.
- **Appearance** — Auto, Dark or Light (Auto follows macOS), your accent and ground, a dark frame round the light chat, the text size, and what else the status
  bar shows (a right-click on the bar picks that too).
- **Chat list** — a card you click to choose its parts, down to the square of the project's colour (the list bar's Display has them too); the card size (*One line* keeps every card one height, with a line for the question, a PR that needs you, what it is doing or the last word; or larger only where a chat needs you); *Its words on one line*, for the last word at Medium, and the prompt and reply at Large.
- **Terminal** — the drawers' font and its glyphs, ⌥ as Meta, and a screen reader in the drawer (on by itself while VoiceOver runs). A font you installed yourself, a Nerd Font say, is read from your Fonts folders (`~/Library/Fonts`, `/Library/Fonts`), so it is spaced as its maker drew it. **Built-in glyphs** (on at first) draws the lines of boxes, the blocks and Powerline's shapes to the cell's edges whatever the font, on the GPU only. **Built-in icons** (on at first) draws a prompt's icons — the branch, the folder, every other a Nerd Font is patched for — with no such font installed; a picked font's own come first. **Draw on the GPU** (on at first) is lighter on the Mac while Claude writes and joins the lines of its boxes, for some 40 MB more a terminal; at most eight terminals are drawn that way, and one the GPU lets go of is drawn as before, then on the GPU again when it next comes up half a minute on (twice at most). Turn it off for a font whose file is in neither Fonts folder (the GPU draws a stand-in), to save that memory, or if a drawer tears. **Auto-tiling** gives every new zsh or vim a pane of its own, and **Split by dropping a tab on an edge** (on at first) lets a tab held at a pane's edge split it there.
- **Usage** — what the board keeps of your usage, each off until you turn it on: your plan's limits over time (the
  panel's graph — the board then asks for them on its own, a page open or not, every 2 minutes or as often as you pick
  there), each reply's tokens from the transcripts (the cards' tokens in all, in + out, this week's in
  the tooltip; the panel's projects), and with them each
  chat's name and its project, so a chat still counts for its project once it has left the board. Turned off, what a
  switch kept is deleted; *Forget…* deletes all of it. Never a prompt or a reply.
- **Projects** — your repo folders and their GitHub org (⌥⌘N lists every repo and clones the ones you don't have), the
  project ⌥⌘O starts a chat in, a colour per project, and the projects you hid.
- **Jira** — your site, email and API token (the token goes to your keychain, never into the file).
- **Chat** — the chat's repo: a new one, one you're in, an invitation to join; or leaving it (see below).
- **Tesla** — your car: the app it goes through, how often it is read, what it tells you, its controls (see above).
- **Updates & access** — where the board's update stands, what it follows (releases, or every commit) and whether it
  updates itself (off to begin with: the status bar says when a release came, and *Update now* takes it), whether the board's key is required yet and a new key
  (every browser then asks for it again), and where the setup file is.

The sidebar's foot has the keyboard shortcuts and the tour.

When the board learns something new, *What's new* shows it once, an example a page — Space's four the first time, then four on tabs and panes.
*Later* brings it back the next day; ⌥⌘L › What's new and the keys' sheet (?) open it whenever.

The setup is a file of yours, `~/.config/peixairada/config.json` (`$XDG_CONFIG_HOME` moves it) — edit it by hand or
keep it with your dotfiles; the board picks up a change within seconds:

```json
{
  "roots": [{ "dir": "~/code", "org": "my-org" }],
  "quick": "my-service",
  "projects": { "my-service": { "abbr": "SVC", "color": "#2f7fd8" } },
  "jira": { "site": "https://my-org.atlassian.net", "email": "me@my-org.com" },
  "chat": { "repo": "my-org/chat" },
  "car": { "region": "eu", "clientId": "…", "domain": "key.example.com", "poll": { "open": 10 } }
}
```

What the board records as you use it — done ticks, titles, pins — stays in `~/Library/Application Support/peixAIrada/`,
with its key (`key`) and VS Code Web's token (`vsweb-token`). What Settings › Usage keeps goes in `db/board.db` beside it,
a SQLite file readable by you alone (Node 22.13 or later; an older one keeps none and says why there).

**What leaves your machine**: only `gh` (PR states, clones), the plan-usage call (while a page shows it, and on its
own while Settings › Usage keeps it), with it your usage credits' balance (once you turn it on there), Jira (once you set it up), Spotify (once you sign in, while a page shows it), `claude -p` for a PR's second opinion (only with Settings › PRs' switch on: the message that named the PR in a chat
that does not own it, the reply after it, both chats' titles and the PR's title, author and branch — to Claude, as
any of your chats' words go), the
chat's GitHub calls (once you join one — with none, a look for an invitation every ten minutes) and, for a GIF a
message links, its host's (Giphy, Tenor, Imgur), Tesla (once you set the car up), a `git
fetch` of the board's own checkout every half hour (its updates) and, with VS Code installed, an hourly look at VS
Code's update service (so VS Code Web has its newest build before you open it). Transcripts hold everything Claude
read: keep the server on `127.0.0.1` — past it, the key crosses your network unencrypted.

<details>
<summary>Environment variables</summary>

| Variable | Default | |
|---|---|---|
| `PORT` | `7331` | the board's port |
| `NOTIFY` | `native` (`off` with the app) | who posts notifications |
| `USAGE` | on | `off` hides the plan usage |
| `JIRA_API_TOKEN` | the keychain's | the Jira token, if you'd rather not keep it in the keychain |
| `UNDO_CLOSE_MS` | 10 s | how long a zsh closed from its tab can come back; `0` ends it at once |
| `DRAWER_IDLE_MS` | 24 h | an unwatched idle Claude in its drawer ends itself; `0` never |
| `VSWEB_FRESH_MS` | 1 h | how often VS Code Web's newest build is fetched ahead of time; `0` never |
| `CLAUDE_BIN` `GH_BIN` `CODE_BIN` `TASK_BIN` | from `PATH` | where the CLIs are |
| `CHROME` | Google Chrome | the headless Chrome lunch's Instagram looks and the browser checks run — chrome-headless-shell where Google Chrome is blocked |
| `CLAUDE_DIR` · `STATE_FILE` | `~/.claude` · `~/Library/Application Support/peixAIrada/state.json` | what it reads · keeps |
| `CONFIG_FILE` | `~/.config/peixairada/config.json` (beside `STATE_FILE` when that is set) | the setup |
| `DB_FILE` | `db/board.db` beside `STATE_FILE` | what Settings › Usage keeps |
| `KEY_MODE` | — | `lax`: requests without the key answered until the app's page first brings it (the default before 2026-11-06) |

The login agent takes `PORT`, `NOTIFY`, `CHROME` and your `PATH` at `scripts/launchd.sh install`.

</details>

## Hacking

`npm test` · `npm run check` (with the lint and the format: `npm run format` is Prettier and ESLint's fixes, `npm run lint` ESLint) · `npm run scenarios` · `npm run shell` (the app's own window, read off its pixels, out of your way). The pictures are taken on a made-up board
(`scripts/readme/board.mjs`), never yours: `npm run scenario -- scripts/readme/shots.mjs` redraws the stills, and
`npm run scenario -- scripts/readme/clips.mjs --timeout 900000 [-- <clip>…]` the README's clips (animated WebP, by
libwebp's `img2webp` — `brew install webp`); VS Code Web's want the `code` CLI. The browser checks drive Google Chrome
(`CHROME` points at another; under chrome-headless-shell three scenarios that need Chrome's newer headless are skipped); `npm run webkit` runs the board in WebKit, the app's engine, and `npm run perf` measures
what it costs there on a busy made-up board (`-- --against <commit>` beside an older one, `-- --app` the app as it
runs). The API from a terminal wants the key too: `scripts/board.sh /api/terminals` sends it; `npm run verify` and
`npm run webkit` hand the page the live board's (`KEY=` for another). [CLAUDE.md](../CLAUDE.md) holds the working
notes, [DECISIONS.md](DECISIONS.md) what is open, decided against and decided.

Home's sea is [*ocean sunset*](https://ascii.rest/ocean-sunset/) by [bas3line](https://github.com/bas3line/ascii)
(MIT), ported as it stands for dusk; the other hours, the moon, the lights and the leaping fish are ours.
