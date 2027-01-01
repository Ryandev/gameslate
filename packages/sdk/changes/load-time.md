- **NEXT** (PLUGINLOAD-34, REPORTS-57): each of a load's two steps, running the file and `describe`, has 8 seconds of work, in place of 3, so a slow PC no longer refuses a good plugin with every
  game in it. What a plugin may cost is unchanged: `mabel-plugin validate` refuses one past 250 steps or 4 million letters. Code that never ends is stopped after the 8 seconds
