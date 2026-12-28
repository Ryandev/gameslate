- **NEXT** (REPORTS-53 to REPORTS-55): a plugin switched off for breaking a sandbox limit reads its
  game again by itself: the core opens it a new session, in a fresh runtime, without the game being
  relaunched. A poll that ran over its time gets that at once, then after 30 seconds, doubling to 15
  minutes for each further one within the hour; memory, stack and read limits, and a call over 2
  seconds, get 3 an hour. `createSession` may therefore be called again while the same game runs.
  `GamePlugin` and `PluginSession` have an optional `switchedOff()`, which the core's sandbox sets
  and a plugin leaves out. A poll that returns after twice its time now gives no state (it gave the
  late one before, then nothing more).
