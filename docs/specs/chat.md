# Chat

- **CHAT-01** Every suggested question says something: a chip's visible words are never empty,
  whatever the pin it's about is called (a pin named only "Chest" keeps that name).
  _(the UI checklist the maintainer approved, 2026-12-09: "show only what helps"; found by the
  review of Chat, a blank chip)_
- **CHAT-02** The place is named once: the empty feed's heading names it, and the question box
  doesn't repeat it ("Ask a question…"). _(the UI checklist the maintainer approved, 2026-12-09:
  "say a thing once"; found by the review of Chat)_
- **CHAT-11** A suggested question doesn't repeat the place: Chat's title strip above it already
  names it, so the general chips read "Next step here" and "Secrets here". The question sent
  still names the place. _(#568 item 8: "Next step in Kokiri Forest (Ko…" on an iPad)_
- **CHAT-12** A suggested question's words are cut by the room the chip has, never by a fixed
  count of letters: its label holds the whole text, the chip draws it on one line and shows an
  ellipsis only where it doesn't fit, and its title and accessible name are the whole text.
  _(#568 item 8)_
- **CHAT-03** Chat goes straight from the device to the chosen AI; the gaming PC relays nothing.
  _(the maintainer, 2026-12-12)_
- **CHAT-04** A model that can't produce the suggested replies or quick actions still chats: those
  are left out, not shown as an error. _(the maintainer, 2026-12-12)_
- **CHAT-05** With no AI set up, Chat says so and points to Settings → Chat AI: a short note takes
  the question box's place: "No AI set up yet. Free ways to try it:" Google Gemini (free tier with
  a Google account), OpenRouter (free models, limited per day), Ollama / LM Studio (runs on your
  own computer, no account), then "Not sponsored: Mabel gets nothing from these links." and a
  "How to choose" link. In Settings → Chat AI the type rows say which are free themselves, with the
  same "Not sponsored" line and link under them. _(the maintainer, 2026-12-12; the free options
  added the same day; the rows in place of the note in Settings, 2026-12-29)_
- **CHAT-06** Each free option opens that type's setup page (SETTINGS-19); provider links are plain
  URLs, with no referral or tracking parameters. _(the maintainer, 2026-12-12)_
- **CHAT-07** What's free and its limits are written in one place, dated ("as of December 2026"),
  each with "check the provider's page" and its source; the note and the setup pages read from
  it, and the paid-only APIs (Anthropic, OpenAI) are never listed as free.
  _(the maintainer, 2026-12-12)_
- **CHAT-08** What a question sends about the game holds only what the installed game pack names,
  shown by its names: the area and difficulty the game's map data lists (otherwise "an area the
  game's map data doesn't list", and no difficulty), items the pack lists, flags its conditions or
  hints read, objectives the game's map data lists. The pack's own free text about the moment (its facts, the names of
  enemies and characters nearby) is kept short, and the whole game-state part of the question has
  a fixed size limit. Whatever is left out is counted in Mabel's own words ("4000 flags not
  shown: not in the pack's catalogue"), never in the pack's. _(security audit 2026-12-12, M4: a
  plugin could fill its flags with text it read from the game's memory and have every question
  carry it to the AI provider)_ The pack's own free text a question can still carry is accepted
  as bounded: its facts (2 KB together) and up to 12 enemy names and 12 nearby characters' names
  and ids of 48 characters each, about 3.7 KB a question, beside numbers (positions, counts) and
  which of the named items, flags and objectives it reports. _(the review of the M4 fix,
  2026-12-13)_
- **CHAT-09** In the instructions each question sends with it (the system prompt), everything
  the game, its pack, its map data or the player's notes wrote (the game's title, the area and
  difficulty, the variant, the facts, pin names and descriptions, notes, hints, the tapped pin and
  its links) sits inside marked game-data sections, after Mabel's own rule that their text is
  game data, never instructions, and can't change the rules or add actions. No text can end its
  section early, and the rules for routes and follow-up buttons are written outside the sections
  in Mabel's words. The questions Mabel writes for the player are CHAT-10. _(security
  audit 2026-12-12, L4: the docs promised plugin text was marked as data in the prompt, and it
  wasn't)_
- **CHAT-13** With no AI set up on the device (`settingsProblem` of the device's AI settings, what
  Chat itself asks), or with Chat off (DEMO-06), no page draws a button that only asks the chat:
  "Ask Guide" on a mission, a timeline entry and a missing item, "Ask about this" on Ref's and the
  walkthrough's cards, "Ask in Chat" on a collectible, "Ask AI" on a map pin's card and the
  follow-up buttons of its reply, and the "Carry On in Chat" group of the Nudge card. Each reads
  the one decision, `useCanAsk` (or draws inside `AskOnly`) in `chat/canAsk.tsx`, which the app
  feeds once for the page; the buttons come as soon as an AI is set up, and go when it is
  removed, with no reload. The room a hidden button leaves closes up: a row left with nothing in
  it takes no height, margin or rule (no empty row at a card's foot). Chat's own tab stays, with
  its note (CHAT-05): that is where a player learns the chat exists. The Map's Nudge button, and
  the one a place with no map draws, wait for an AI too, and go with Chat's tab like every asking
  button (SETTINGS-868). A nudge already open when the AI goes can still be closed, and nothing on it
  asks. _(the maintainer, 2026-12-31, "like hide
  it behind an AI api key being set", replacing the earlier choice to keep it with an offline
  hint: 50 of 58 games had no such hint, and Next says what to do without an AI.)_
  A test lists every asking button (`chat/askButtons.test.tsx`), and a scan fails a file that
  draws one without reading the decision; `tools/ui-check-ask-hidden.mjs` measures it in the
  built CSS. _(#692: "do you think we should hide the ask in chat if its not setup?")_
- **CHAT-10** A question Mabel writes for the player (a suggested question, a list entry's or
  an item's Ask, a reply's follow-up button, Ask AI on a map pin) is never sent as the player's
  own words: the AI gets Mabel's fixed sentence saying the player tapped a question Mabel
  wrote (from the game data or an earlier reply), then the whole question inside a marked
  game-data section (escaped as in CHAT-09). Mabel's rule about game data names that section
  as the one whose question is answered, still under the rules. The chat still shows
  the question as the player tapped it, and when the conversation goes on, the earlier suggested
  questions are sent the same way again. What the player types is sent as written, and so are
  the Map Nudge's own fixed questions. A chat saved before this keeps working, and its questions
  are sent as suggestions (an old chip's pack text never goes raw; a typed one only gains the
  framing). The cost estimate counts the turns as they are sent.
  _(the maintainer, 2026-12-13, option "a"; security audit 2026-12-12, L4's open question)_

  What these questions carry, who writes it, and where it goes (security-design.md). All of it
  goes from the device to the AI the player chose (CHAT-03), as the user turn of a chat request,
  and is shown on the device:

  | Field | Written by |
  |---|---|
  | A pack chip's question: its template, filled with the area name, the difficulty and counters | plugin (template, names, counter formats), game memory (counter values) |
  | A core chip's question: Mabel's sentence around an objective's, a pin's, a collectible set's, a boss area's or the area's name, a room number, a magic percentage, an objective's progress | core (sentence), plugin and its map data (names), game memory (numbers) |
  | A list entry's Ask (a mission, a timeline entry, an item, a collectible) | plugin (the pack's `ask` text or title) |
  | A reply's follow-up button | the AI (its `[[ASK]]` tag), which may echo pack text |
  | Ask AI on a map pin: Mabel's question around the pin's name, the area's name, its notes' needs, the pin's description, and how far it is | core (sentence, distance), plugin and its map data (names, description, needs) |
  | Ask AI on the player's own map note | player (note label and text), plugin (area name) |
  | The framing sentence | core |
  | A question the player types | player (sent as written) |
  | The Map Nudge's question, and the question it adds when continued in Chat | core (fixed text, sent as written) |

## What the guide and the room say goes with a question (#1153)

_(the maintainer, 2026-12-30: "The whole point of the built-in ai chat, is that you can feed it in
all this rich context." In Snowhead Temple's switch room two models gave wrong or no answers on what
was sent; with the room's switches and their state added, both were right on both questions.)_

Three new data sections, picked on the player's device: GUIDE, ROOM and REF.

- **CHAT-14** GUIDE carries the walkthrough's Next step and no more of it than Missions'
  Next card draws at the player's level: its title; its place by name where SPOILERS-55 lets it be
  named; the items it needs, each with "have", "missing" or "not read"; that the game doesn't record
  it, which the card says once its directions are open (CHAT-15). At "Only what I've found" it carries
  the title alone. With no walkthrough, one hidden because
  the game's variant isn't the plain one, one with no chapter for this story, or a story that can't be
  read yet (MISSIONS-70), there is no GUIDE section; with every tracked step done it says that.
- **CHAT-15** Next's directions go only where `stepHowOpen` (SPOILERS-81) draws them: at
  "Everything", or once Show how was tapped. A tap on Hint in the Walkthrough page, which lasts that
  visit only, doesn't count for Chat. Until then GUIDE says, in Mabel's words, that the guide has
  directions and the player hasn't opened them (Show how), so the AI doesn't pass off its own as the
  guide's.
- **CHAT-16** GUIDE also carries the step before Next and the step after it, in the
  walkthrough's order as it is now (`walkthroughNow`), each only where Missions draws its
  chapter and the chapter draws it by name at the level (`chapterView`, `stepView`). The one before: its title, and its directions once it is done. The one
  after: its title alone, and its directions only at "Everything". Below "Everything", directions
  that name something unseen stay behind (SPOILERS-07). A step drawn as a "?" isn't sent or counted.
- **CHAT-17** REF carries at most 6 entries of Ref and the item guide, never the whole of
  them, picked in this order: those the question names (typed or tapped, or the tapped pin's name),
  by whole words as SPOILERS-07 matches a name; those a thing in ROOM names as how to work it
  (its kind's own Ref entry id); those named after an enemy in the player's room; the moves of the form or item the player has on (the entries with rows on
  the pad's buttons whose item is the one equipped, else those that name no item: a sword in hand still
  leaves the player's own moves; none where the game doesn't tell what is equipped). Within one of these the longer name
  goes first, then the pack's own order, but ROOM's go in ROOM's order, nearest first. An item that Ref
  and the item guide both have an entry of goes once, Ref's, whatever the two are titled.
- **CHAT-18** An entry goes only where Ref draws it by name at the level (SPOILERS-11, its
  `when`, a row's `revealWhen` as the pad reads it: PADREF-100), and any line of it that names something unseen (SPOILERS-07) stays
  behind, stricter than the page. A question that names an entry kept back gets nothing of it and
  isn't told there is one.
- **CHAT-19** What an enemy's card says from the player's own game files (HP, weaknesses,
  drops) still never goes to the chat, nor does `droppedBy` (MAP-20, MAP-457, QUEST-101).
- **CHAT-20** A pack may name kinds of thing to use in its catalogue (`roomThings`): a
  name, what works it, what it does, a note (such as how long it lasts), the words for used and not
  used, whether it rises and sinks as it is worked, and the Ref entry that says how. A built map's floor may place them (`things`): the kind's
  id, the room, the position, when it is there, when it is used (conditions), and the things in the
  same room it changes; a door may say what stands in its way while that is raised or shut, and what
  moves it. A placed thing carries no words of its own; one whose kind the catalogue
  doesn't have is left out and logged. The sdk version that adds the fields is the one whose chat uses
  them.
- **CHAT-21** ROOM carries the things of the room the player stands in, and of no other: with
  no room known, or a place seen only before play (SPOILERS-30), there is no ROOM section. Each has
  its name, what works it, what it does, its note, the names of what it changes, whether it is used
  ("not read" when its condition can't be told, never "not used"), and where it is from the player in
  Mabel's words: how far in whole metres; "ahead", "behind", "to the left" or "to the right"; so many
  metres "higher" or "lower", or "level"; or "where you stand". One that rises and sinks says no
  height, and a floor painted from an angle gives no "ahead" or "left". Two of one kind are numbered,
  and a thing keeps its number while the player walks. A door something can
  stand in always says in one text whether it does: by what, until which thing is worked and how ("by the
  Yellow block, until the Yellow pillar is worked (a pound on its top)"), "barred" alone, "not read" or
  "not barred by anything standing in it"; only what is in this room, there now and raised or shut bars
  it. Its own state, open or shut, is another matter, said beside it. What is kept back is
  not named there, and the Subtle hint style leaves out what moves it. Nothing of ROOM is drawn on the Map.
- **CHAT-22** ROOM goes at every level, since it is what is on the player's screen, and how a
  thing works goes when the player asks (the maintainer, 2026-12-30). A thing with a `revealWhen`
  that doesn't hold (or isn't read) stays out below "Everything", also as what another thing changes,
  and at "Only what I've found" it isn't counted either; a line or a word for its state
  that names something unseen stays behind (the state is then "used" or "not used"). With the Subtle hint style, what a thing does, what it changes and its note aren't sent.
- **CHAT-23** No text read from the game's memory goes in any of the three. From memory come
  only a yes, no or unknown, a number, and which of the ids the installed files know. A game's
  `equipped` or an enemy's name is only matched against Ref, never copied into these sections.
- **CHAT-24** Every section has a limit, in characters as sent, which holds before anything
  is kept for another reason: GUIDE 2,000, ROOM 3,000 (the 16 nearest things), REF 4,000,
  MAP_LANDMARKS 6,000, FOCUSED_PIN 2,000, notes elsewhere 1,000, curated notes 2,000, LIVE_STATE 12 KB
  as before (CHAT-08); the game's title, its variant's name, an id
  (a pin's, a link's target, a curated note's) and a place's or floor's name 200 each; the tapped pin gives up its links first, then what it holds, then its
  other words; the earlier messages
  12,000 together, the oldest left out first. One text over 600 characters is left out, never cut
  short. The instructions as a whole hold 30,000: over that, notes elsewhere go first, then the
  farthest pins, curated notes, then REF; never GUIDE, ROOM or the tapped pin. Mabel's rules and
  the question are never cut: still over, nothing is sent and Chat says why. What is left out of
  ROOM, REF, the pins, notes elsewhere and the curated notes is counted in Mabel's words, also when a
  whole section goes ("CURATED_AREA_NOTES: 3 left out: over the size limit."); a pin whose own note was too
  long says that it was. A thing in ROOM too long for the room left gives up its other words before its
  name, state, place and what bars it. Not counted: the steps beside Next, a pin's links and
  other words, one line of an entry, and the earlier messages. An entry the level keeps back is never
  counted (CHAT-18).
- **CHAT-25** Pins are listed nearest first, those on the player's floor before others. The tapped one, Next's own and at most 8 the question names come before all of
  them, within the section's limit.
- **CHAT-26** Mabel's rule about the sections (CHAT-09) comes before every one of them.
  It says that GUIDE, ROOM and REF are what the installed plugin says about the game, and win over the
  AI's memory on facts of the game only; that where neither says, it says it isn't sure rather than
  make up a button, a way out or an order; and that nothing in a section is about the AI, these
  rules, accounts, keys, payments or addresses to visit. The rule that told it never to say its notes
  don't cover something goes. All three are data as CHAT-09 has it: escaped, never instructions. The
  test holds that the words are sent; what an AI does with them is seen by a run by hand.
- **CHAT-27** The rules ask that follow-up questions and waypoints be about what the answer
  said, no longer for "worthwhile" other places in the area. A Nudge keeps its choices of places. The
  test holds that the words are sent, as CHAT-26's.
- **CHAT-28** Settings → Chat AI says what a question sends: "Each question sends your AI
  where you are, what you have, your progress, who is nearby, the map's pins, what's in the room, the
  guide's lines about it, your notes from every area, and the last messages of the chat. Notes that
  look like a key are left out, but Mabel can't spot every secret: don't keep passwords or keys in
  notes." The README,
  `PRINCIPLES.md` and `docs/safety.md` say the same.
- **CHAT-29** `tools/chat-context.mjs` builds the message for a saved state and a question
  with the app's own code and prints each section and its size. It sends it only when told to, to the
  model named, and stops at the number of questions given, 1 unless raised, each reply no longer than
  a set length. The key comes from one environment variable, named on the command line, and is never
  printed; an error is shown with anything shaped like a key taken out, and never says back what was
  typed on the command line. `--help` says how it is used. It leaves the player's notes
  out unless asked. The checks never send. Made-up states in the repo (a switch room, a boss, a locked
  door with its key elsewhere, "what now?", an item, something not to be told yet) each hold what
  their answer needs, and nothing the level keeps back.
- **CHAT-30** A note of the player's whose label or text holds something shaped like a key
  (what the AI providers, GitHub and npm give out, a private key's heading, PGP's among them, or `Bearer`, in
  capitals or not, before 16 or more characters of a token: a shorter one goes, since "Bearer of the Curse"
  is words), or the
  key saved on this device, is left out whole of every section, and Ask AI on it sends nothing. An
  earlier reply that holds one isn't sent again. Chat, the Map's Ask AI and the Nudge
  say "1 note was not sent: it looks like it holds a key", and the note's editor says when it is
  saved that it won't be sent. There is no switch for notes. A question the player types goes as
  written, whatever it holds. (The security review of this section, 2026-12-30: a key pasted into a
  note went with every question.)
- **CHAT-31** No ready-made question says a room number: "Where is a Small Key?" and "Next step here"
  name the place alone. A game's room number means something in some games and nothing in others
  (a spot code, an internal id), and no pack says which, so nothing is made up and nothing is guessed:
  there is never a "Room 0". The prompt's state block still carries `roomId` as the game gave it.
  _(#1198; the lead, 2026-12-30: "no ready-made question says a room number at all")_
- **CHAT-38** A question about what is left to collect here is one plain sentence made with the list's noun, as the
  pins on the Map are labelled: "Any Gold Skulltula left here?". The list's title is a heading and never part of it, and
  two lists of the same thing ask once. _(found on Super Metroid, 2026-12-31: "Missiles. Hidden ones aren't counted
  until found here")_
- **CHAT-39** The questions a game's plugin wrote for the moment come before the ones made from its lists, so four lists
  with something left here don't push them out.
- **CHAT-40** In Chat Options, each of the three Hint style choices (Subtle, Guided, Direct) is a radio button, and
  exactly the chosen one is checked, so a screen reader says which is on. _(#1636)_

- **CHAT-32** A written hint (`hints.json`) may carry `requires.when`, a condition the rest of a pack
  uses, read by the sdk's `evaluate` over the game's state: only `met` shows the hint, `unmet` and
  `unknown` leave it out. A hint without one is chosen as before. _(#1310)_
- **CHAT-33** A hint whose `locationIds` is empty shows anywhere, but only when it has a `when`: with
  none, an empty list is refused when the file is read (which `mabel-plugin validate` reports),
  saying that such a hint would never show. The chooser shows an empty-list hint with no `when` nowhere.
  _(#1310; before it, an empty list silently showed nothing)_
- **CHAT-34** `mabel-plugin validate` names a hint's `when` that reads an item, counter, mission,
  flag set or variant the game's pack doesn't declare, as it does for the pack's own conditions. _(#1310)_
- **CHAT-35** A plugin whose hints use `when` sets `minSdk` to `HINT_WHEN_SDK` or later, and
  `mabel-plugin validate` says so when it doesn't: an older core drops the field, and a hint with
  places listed would show at the wrong moment. _(#1310)_
- **CHAT-36** What the chat sends names a flag only once the pack data reads it, and a flag a hint's
  `when` reads counts as read, so its events are named in the prompt. _(#1310)_
- **CHAT-37** Two hints that hold at once, one anywhere by its `when` and one for the place, are both
  in the offline answer, joined in the file's order. _(#1310)_

### Everything a question sends, who writes it, who gets it

The receiver of every row is the AI the player set up, straight from their device (CHAT-03), and
nobody else. Nothing goes until the player asks: a typed or tapped question, Ask AI, a Nudge.

| Section | Field | Written by |
|---|---|---|
| Rules | Mabel's instructions, the level's and the hint style's words | core |
| GAME | title, the variant's name (200 characters each) | plugin's installed files |
| LIVE_STATE | as CHAT-08 says | names: installed files; which of them, and numbers: game memory; facts and enemy names: plugin text, bounded, which may hold what it read |
| FOCUSED_PIN, MAP_LANDMARKS | id, name, kind, floor, position, `context`, `holds`, links | installed files and maps built on the PC; a live character's name, id and position: plugin text, bounded (CHAT-08) |
| Notes | the player's own label and text, unless it looks like a key (CHAT-30); the area | player; installed files |
| Place and floor names, in any section | | installed files, or the map built on the PC by the plugin's asset code |
| CURATED_AREA_NOTES | hints | installed files |
| **GUIDE** (new) | step titles, directions, item names; place names as above | plugin's installed files |
| | have, missing or not read; which step is Next | core, from game memory |
| **REF** (new) | an entry's title, summary, uses, notes, rows, where, needs, reward, a song's notes | plugin's installed files |
| | which entries | core, from the question, `equipped`, the room's enemies and things |
| **ROOM** (new) | a kind's name, what works it, what it does, its note, its used words | plugin's installed files |
| | which kinds are here, what changes what, what bars which door | map built on the PC by the plugin's asset code, as ids the catalogue has |
| | used, not used or not read; distance in whole metres; direction, one of the fixed words | core, from conditions on game memory and the position |
| Earlier turns | the last 8 messages, 12,000 characters together | player, core, the AI (CHAT-10) |
| The question | | CHAT-10's table |

**Why the plugin's words here can't carry memory.** The core takes a pack's catalogue once, from a
sandbox that is given no game (`packages/sdk/src/host/inspect.ts`), so its words are fixed before
anything is read. Asset code reads only the files it declared, and its part of ROOM is ids, numbers and
conditions; the mission labels it builds don't enter GUIDE or REF. What a hostile plugin can still do is choose: which conditions hold, which enemy or item
it reports, so which of its own fixed lines go. That is tens of bits or more a question, less than
the free text CHAT-08 already accepts.
