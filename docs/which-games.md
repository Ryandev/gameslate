# Which games we support

**Decided (the maintainer, 2026-12-28):** GameSlate is for single-player games without anti-cheat. "A line
that's fair, that we won't cross, is support for PvP multiplayer, or network competitive play."

## Yes

- Games you play on your own, on PC, in an emulator or as a port.
- The single-player side of a game that also has an online or versus mode.
- Playing **together**: co-op in a game that is otherwise single player. Everyone wants the same thing, so
  nobody loses by it.

## No

- **Games that use anti-cheat**, whatever mode you play. Reading such a game can get a player banned.
- **Playing against other people**: PvP, ranked or competitive play over a network. A live map there is an
  unfair advantage, however honest the player.
- **Anything about an opponent who is a person**, in a game we do support: never their position, health or
  items. This includes games where another player can enter yours.

## When it isn't clear

Ask who loses if one player has GameSlate and the other doesn't. If the answer is a person, we don't build it.

Before work starts on a game, write down what was checked: whether it has anti-cheat (and in which modes),
and whether other people can appear in it as opponents. If they can, say how the plugin leaves them out,
or that it is for offline play only.

This is a rule for what we build, not a check in the code: GameSlate doesn't look at whether a game is
online. Someone else's plugin is their own, but we don't list one that crosses this line.
