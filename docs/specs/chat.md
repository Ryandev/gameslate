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
  own computer, no account), then "Not sponsored: GameSlate gets nothing from these links." and a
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
  a fixed size limit. Whatever is left out is counted in GameSlate's own words ("4000 flags not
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
  its links) sits inside marked game-data sections, after GameSlate's own rule that their text is
  game data, never instructions, and can't change the rules or add actions. No text can end its
  section early, and the rules for routes and follow-up buttons are written outside the sections
  in GameSlate's words. The questions GameSlate writes for the player are CHAT-10. _(security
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
  its note (CHAT-05): that is where a player learns the chat exists. The Map's Nudge button stays
  too: with no AI it still answers, with the registry's offline hint and the note (CHAT-05).
  A test lists every asking button (`chat/askButtons.test.tsx`), and a scan fails a file that
  draws one without reading the decision; `tools/ui-check-ask-hidden.mjs` measures it in the
  built CSS. _(#692: "do you think we should hide the ask in chat if its not setup?")_
- **CHAT-10** A question GameSlate writes for the player (a suggested question, a list entry's or
  an item's Ask, a reply's follow-up button, Ask AI on a map pin) is never sent as the player's
  own words: the AI gets GameSlate's fixed sentence saying the player tapped a question GameSlate
  wrote (from the game data or an earlier reply), then the whole question inside a marked
  game-data section (escaped as in CHAT-09). GameSlate's rule about game data names that section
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
  | A core chip's question: GameSlate's sentence around an objective's, a pin's, a collectible set's, a boss area's or the area's name, a room number, a magic percentage, an objective's progress | core (sentence), plugin and its map data (names), game memory (numbers) |
  | A list entry's Ask (a mission, a timeline entry, an item, a collectible) | plugin (the pack's `ask` text or title) |
  | A reply's follow-up button | the AI (its `[[ASK]]` tag), which may echo pack text |
  | Ask AI on a map pin: GameSlate's question around the pin's name, the area's name, its notes' needs, the pin's description, and how far it is | core (sentence, distance), plugin and its map data (names, description, needs) |
  | Ask AI on the player's own map note | player (note label and text), plugin (area name) |
  | The framing sentence | core |
  | A question the player types | player (sent as written) |
  | The Map Nudge's question, and the question it adds when continued in Chat | core (fixed text, sent as written) |
