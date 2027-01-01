- **NEXT** (PLUGINLOAD-25): code that fills its memory is stopped at twice its limit, whatever it fills it with, and reads as `over-memory`; before, large strings and arrays
  went far past it and held the load longer than its time. Every plugin released so far fits, so a plugin has nothing to change.
