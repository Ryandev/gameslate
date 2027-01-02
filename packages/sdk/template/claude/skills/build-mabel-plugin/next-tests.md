# Tests of a walkthrough and Next

Read when the plugin has a walkthrough, side quests or anything else that ticks: what each step, mark and Next is held to.
Next to `tests.md`, which holds for every test.

- **Count the walkthrough's steps that name a pin.** The Map can only ring Next where a step has one: 50
  of the two Zeldas' 128 did. A step without one is on the test's list, with its reason (2026-12-26).
  That list goes stale: try each step on it against the pins the map has now. Nine of Castlevania's
  already had one to name (2026-12-26).
- **A step's place is one the game can be in while the step is Next, and its pin stands there then.** "The pin is on some map" proves
  nothing: one episode goes straight to another place, some walks are another character's, and "Leave by the south gate" named a
  statue in the swamp beyond it (Super Mario Sunshine, Paper Mario, 2026-12-31). Write the game's own choice of place as a small model in
  the test, apart from the guide, and ask it at each step. A person's pin has the live person's label, or both are drawn.
- **Check an order of steps against how each place is reached,** not only against what a source lists: three
  masks "in any order" would have left a player stuck, for each opens the way to the next (2026-12-26).
- **Look at every step's picture on one sheet, open one trail step per layout, and try the longest text:**
  unreadable words, a faceless giant and a button off a phone's edge passed every test (2026-12-26).
- **A step with no `done` is never ticked, and Next walks past it.** Each such step says why it has none: "Sink to
  the temple" stayed open for the rest of the game (2026-12-27).
- **A quest's button never goes to a step's `goal` pin:** the Map draws one only while Next is that step. Give
  the quest a plain pin at the spot, and test that it is drawn with Next elsewhere, not only which id was
  chosen (2026-12-27).
- **A step's `done` also takes what can only come after its moment.** Go through every setting of the
  port's that skips a scene or opens a way early, and test the whole story played with those flags never
  set: Zelda's Next went back for ever to steps the port had passed by (2026-12-27).
- **Test a chapter with a skippable thing missing.** It is drawn as finished only when every step in it is
  done, so a step resting on an item that can be skipped, eaten or traded needs what comes after it too.
  Story tests that do every step in order never hold a save with one missing: all six medallions were won
  and the Ice Cavern still open, for want of a tunic (2026-12-27).
- **Next's test loops over every value the story can hold,** not the ones the steps name, and checks both sides
  of each boundary: the step before is done, this one is Next.
- **The story's last step ends on any of the game's endings,** not only the first (Hollow Knight, 2026-12-29).
- **A step ends on the thing done,** never on standing near it, and one that ends when a scene has played is tested with the
  scene left part way.
  It ends where its ring ends, so a walk through two doors is two steps: past the first, Show on map pointed behind him (Resident Evil 4, 2027-01-02).
- **A step ended by holding a thing needs a mark for its use too:** the thing can be given away, used up or taken by the story, and Next then
  goes back for it (Silent Hill, Resident Evil 4, Paper Mario, by 2026-12-31). Rest it on the mark of the pick-up, or pair the thing with the
  mark its use sets. The test uses each thing up (out of the bag, that mark set) and Next must not move back; another fails on a step
  whose only sign is "holds".
- **What does the step still ask for after the moment that ticks it?** Its words fold away then, so a second action or a thing to
  fetch for a later step goes in the next step, or one of its own, and the step that uses the thing `needs` it. Read each `done`
  beside its text; search the texts for "then", "keep", "bring", "bottle", "before you leave", and for every item's name in any
  case that isn't in `needs`. The maintainer was stranded by water told in the mask's step (2026-12-28).
  A line that starts "After the fight" in a step that ticks on the fight is always read too late, and holding a thing that still has
  to be delivered is not the end of its step (Wind Waker's bell, Chrono Trigger's mended sword).
- **Look for give-aways in the story step by step, and once with everything met and nothing held:** the two find different tips
  (Twilight Princess, 2026-12-30). Build the save before each step from the steps' own `done`s and list all that is drawn in it: names, notes,
  floors, pins, the names of places and rooms, and any page open from the start. Look for a tool's plain words too ("a claw", "arrows"), not only its label.
  `spoilerProblems` compares conditions word for word, so it can't say when a name is really told: this found four real leaks in
  Super Mario Sunshine. Metal Gear Solid's was a How to Play page (2026-12-30).
- **A sign is only good beside the steps before it.** "The first one's gun is back in hand" stood for a late step, was true from the
  first minute, and named its secret at the start. Ask each `done` of a new game (Resident Evil 3, 2026-12-30).
- **A made-up state starts from a save at that step,** with only what it is for changed. Built from nothing, its marks contradict it: a chest stood
  opened under "Next" (Paper Mario, 2026-12-31), and a late save with the items but not the scenes seen stops the walkthrough at an earlier step
  (Ocarina, 2026-12-28). Check which step is Next before judging its screens.
- **Run the spoiler test before writing all the steps' text.** A person's or an item's name inside a chapter's
  or a place's title hides that title.
- **Walk the whole walkthrough step by step in a test,** once doing everything and once for each step that can be missed, from there on: seven places where Silent Hill's Next stuck or went back (2026-12-29).
  Play each `orDone` too, and end every chapter on a step the story can't go on without: one ending on a relic nobody needs holds Next there
  for good (Castlevania, four chapters, 2026-12-30).
  Then play whole games with a player who does only what Next says, and check its words (which colour, how many): one who gathered every colour
  by himself hid advice that named a useless one (Pikmin, 2026-12-31).
- **Every mark that ticks is held against the game's scripts, and the template test asks for the proof.** The kit can't read scripts, so
  your disc or cartridge test loops over `HELD_MARKS[<pack id>]` (`plugin/held-marks.ts`, each mark named by kind and id: `step:<chapter>/<step>`,
  `mission:<id>`, `mission-step:<mission>/<step>`, `chest:<set>`, `ref:<section>/<entry>`) and `plugin/marks-held.test.ts` names every step,
  side quest, mission step, chest list (one read from a runtime file too: it can't be looked at here, so only your test can hold it) and Ref or item-guide entry (boss, "come back for this") with a `done` that isn't there. Super Mario RPG's side quests were
  left out of the cartridge test: one ticked on entering a town, one a chapter late (2026-12-31).
- **Walk it by the game's own scripts too:** doors, keys, what shuts and opens, what is given, with later steps' marks held back. It found a step
  whose mark only the other story sets, so a player would have been stuck (Resident Evil 2, 2026-12-30). Say in its header what it can't see.
- **To say a scene ends a step, follow what starts the scene,** not only the tests inside it: the test for the story may stand round the call
  (Resident Evil 2, 2026-12-30).
- **A second mark that ends a step is checked in every story that has the step, and for who sets it.** One was a herb's in the other story, and one
  was a medal the partner finds and throws away: the step ticked before the player had anything (Resident Evil 2, 2026-12-30).
- **With the title screen's state, the walkthrough names no chapter:** nothing is known there, and Soul Reaver's listed all seven (2026-12-31).
- **A tip's words and its Needs say one fact twice, so test one against the other** (Metroid Prime, 2026-12-29): a list of
  phrases ("charged beam", "white door") with the item each takes, held against every place, found eight that listed too little.
- **Every step of the walkthrough has a place on the Map or a reason written in a test's list.** Late in Metroid Prime, Next
  said "Find the way down" and nothing on the Map showed where.
- **A last step the save has no mark for needs a `done` that can't hold while its story is played,** where detours come after it in the list: with no
  `done` at all, Next loses it once a detour is done (Resident Evil 2, 2026-12-29).
- **Run the steps over a whole recorded game:** what is next may only move on, and must be the last step at the end.
- **Real saves find what built states hide.** Load a few beside the app and read every tab: a chapter's last step rested on the *next*
  chapter's start, so Next sent a player back for a sword they carried. A step is done when its own work ends (2026-12-29).
- **In round 1, print which room's script sets each story number, step by step, and read the list once.** It found what no test did: a step
  closed early by a scene elsewhere, a fight put in the wrong room, a place only another character reaches (Paper Mario, 2026-12-31). A chapter's first number as a save's title gives it isn't the end of
  the job before it: Chrono Trigger's sword step stayed until Magus's Castle, two scenes after the sword was handed over (2026-12-29). Look for every
  order that can write the word, not only the usual one, and past where a script's lengths are lost. Read what the setter asks for first, not only
  the room it is in: some numbers are set only once the next job is done too, so a step ending there keeps the player at a finished job
  (Final Fantasy VII, Xenogears, 2026-12-30).
- **Two jobs in one step hide the second.** One step ran over five trips between three eras. When a story number changes in the middle of a
  step and sends the player elsewhere, it is two steps.
- **Hold each step's mark at every earlier step, all pairs: Next must stay on the earlier one.** "Done once a later step is done" ticked twelve
  steps when one later mark could be had on a first visit (Secret of Mana). A walk through the marks in story order never shows it. So a step ends by its
  own mark, and by a later one only where a place has shut behind the player. Also leave out, one at a time, each thing a later step uses: Next, or
  that step, says where it is (Resident Evil 3, 2026-12-31). One counter that the game only raises is safe; a mark that comes down again isn't for "at least".
  Side quests, bosses and chests are tried early in the same way, not only the story (Spyro 2, Super Mario RPG, Final Fantasy IV, 2026-12-31).
- **Every mark that ticks is held against the game's scripts, not only the story's:** side quests, bosses, chests, "come back for this". Exactly
  the event that gives the reward sets it, and no room's entry event does. Three wrong ones passed 163 tests in Super Mario RPG, one of them set on walking into
  a town. A mark that shuts a thing isn't one that it was had: a chest the game closes for good stood ticked (2026-12-31; a shared test is ticket #1280 in the core repo).
- **"Next never goes back" passes on wrong numbers.** The app takes the furthest step done, so a step that ticks late swallows the next one's turn
  instead. Sweep every story number and also assert that each step gets its turn as Next, against a table of which step each number is in.
- **A memory is played in the real place's own rooms.** A place's number there says when it may be spoken of, not when the way to it opens: Nibelheim
  stood on the World Map as the player left Midgar. Hold every name on a map to the first step that sends the player there, and one the story never
  sends to is named only once this device has seen it (Final Fantasy VII, 2026-12-30).
- **A step ends by what the next scene's script asks for, not by the item.** A shop sold the same Jerky the Chef gives, and the bridge asks for the
  Chef's own mark: holding the item sent the player on for nothing. A story number set before a fight isn't the fight won either; look for the mark
  the script sets after it (Chrono Trigger, 2026-12-30).
- **An id made only for a step's needs is worded to be true in every state that ticks it,** for it can show in Items or
  a list. Test how many ids one pickup adds: two for one thing is a count the player sees (2026-12-30).
- **A prize is where it is handed over, not where it is won.** The tent only marks the Clone as won, and another room gives it: two steps, two places.
  Search every script for what sets the mark and what gives the item (Chrono Trigger, 2026-12-30).
- **The place Next marks is where its text sends the player first.** Sweep it at every story number: a step that began "call on Tata in Porre"
  marked the woods after it, where the chest can't be opened yet (Chrono Trigger, 2026-12-30). Castlevania's second Clock Room was marked on
  the save room named three sentences later.
- **Where the way on has a price counted over the whole game, walk the whole game in one test,** each step giving what its place holds and every
  count carried over, once finding all and once a tenth. Assert that Next never stands before a price he can't meet. Counts typed in for each world passed
  world by world, while who followed Next had 36 of the 50 the fourth asked for. A step that can't be won and pays nothing of the price
  doesn't hold him up (Spyro the Dragon, 2026-12-31).
- **"Never names a later place" is held to who was beaten in real saves,** not only to the marks of places: a save that had beaten three enemies
  of a cove had never been there. A step being over is no proof of its fight either: find the script that begins it (Breath of Fire IV).
- **Do what Next says and see that it ends.** Leave one thing to do at a time, start from several states, follow Next, and ask for a real goal within a few
  turns. "Grow more blue Pikmin" passed every test, though what was short has no Onion to grow it (Pikmin 2, 2026-12-31).
- **A step that uses a thing up is played to the moment after:** the thing gone from the bag and the game's own mark made, Next must not ask for it
  again. Read that mark in the script of the place itself. Saves from the end of a game prove only that a mark is ever set: one door's number off
  was open there too (Resident Evil 4, 2027-01-01).
