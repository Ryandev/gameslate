# The daemon's own memory (#339)

The maintainer's target (2026-12-31): 100 MB of the process's own memory with one game loaded. On
2026-12-31 the lead took an empty Mabel apart on the gaming PC: 32 of its 78 MB was V8's space for
new objects, with 0 to 13 MB in use. "I think we have our winners, cap the scratch space, only load
per game, not per plugin." This file holds the first, small one. The second is
`docs/specs/plugin-loading.md`.

- **MEMORY-01** V8's space for new objects is capped, by the one value in `deploy/node-flags.json`,
  and every way of starting Mabel carries it: the Linux service's `ExecStart`, the `mabel` command,
  and Mabel.exe (its blob's `execArgv`, since it has no command line). Held by:
  `tests/node-memory-flags.test.ts`, which fails when one of the three differs from the value or
  leaves it out, and when the flag doesn't cap a real Node.
- _MEMORY-02 (not built: the gaming PC) The value is the smallest that changes neither the time a
  sample takes nor the longest pause, with a game's state streaming and a page open, with and without
  the cap. A first value of 4 MB (8 MB held, against 32) comes from a synthetic stream on a Mac:
  12,000 states, the same total time at 1, 2, 4, 8 MB and by default, and the longest pause 0.17,
  0.29, 0.88 and 0.83 ms at 2, 1, 4 and 8, against 0.83 ms by default; more collections at the lower
  values (416 at 2 MB, 226 at 4, 142 by default). Not a measurement of the daemon: the PC's run
  (runsheet in the PR) sets the value. Held by: the PC's run, recorded on #339._
