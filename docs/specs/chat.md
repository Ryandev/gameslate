# Chat

- **CHAT-01** Every suggested question says something: a chip's visible words are never empty,
  whatever the pin it's about is called (a pin named only "Chest" keeps that name).
  _(the UI checklist the maintainer approved, 2026-12-09: "show only what helps"; found by the
  review of Chat, a blank chip)_
- **CHAT-02** The place is named once: the empty feed's heading names it, and the question box
  doesn't repeat it ("Ask a question…"). _(the UI checklist the maintainer approved, 2026-12-09:
  "say a thing once"; found by the review of Chat)_
- **CHAT-03** Chat goes straight from the device to the chosen AI; the gaming PC relays nothing.
  _(the maintainer, 2026-12-12)_
- **CHAT-04** A model that can't produce the suggested replies or quick actions still chats: those
  are left out, not shown as an error. _(the maintainer, 2026-12-12)_
- **CHAT-05** With no AI set up, Chat says so and points to Settings → Chat AI: a short note takes
  the question box's place, and Settings → Chat AI shows the same note above the dropdown: "No AI
  set up yet. Free ways to try it:" Google Gemini (free tier with a Google account), OpenRouter
  (free models, limited per day), Ollama / LM Studio (runs on your own computer, no account),
  then "Not sponsored: GameSlate gets nothing from these links." and a "How to choose" link.
  _(the maintainer, 2026-12-12; the free options added the same day)_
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
  in GameSlate's words. Not covered yet: a suggested question (a chip) and the question asked
  about a tapped pin are sent as the player's own words, and still carry the pack's names in the
  question itself (an open design call). _(security audit 2026-12-12, L4: the docs promised plugin
  text was marked as data in the prompt, and it wasn't)_
