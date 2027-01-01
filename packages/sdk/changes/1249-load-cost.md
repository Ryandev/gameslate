- **NEXT** (TEMPLATE-34, TEMPLATE-35, #1249): `mabel-plugin validate`, and so a plugin's `yarn run check`, refuses a build that is too heavy to load: the app
  stops a plugin that takes 3 s, with every game in it. It counts the sandbox's own steps (250 at most) and the letters of the description (4 million at most), never the time, so a busy machine
  changes nothing, and prints both for every build. A refusal names the game that most likely costs the most, and the condition it writes out most often: write one that many rows use once, in the
  catalogue's `conditions`, and name it with `{ ref: '<name>' }`. Every plugin released so far passes, and a plugin repo copies nothing.
