# Replacing a file the daemon is also sending

Windows refuses to replace a file that is open, and a file is open while it is being sent to a page.
On a real Windows 11 run (Ship of Harkinian and 2 Ship, a PC page and a phone page open) 161 of 321
parts failed in Ocarina's first build and 128 of 315 in Majora's, each with a raw error naming a
folder; with no page open there were none (#918). The build wrote its manifest by renaming a
temporary file over it, once, with no retry.

## Criteria

### The replace (`packages/daemon/src/config/replace-file.ts`)

- **ASSETS-60** Replacing a file that Windows says is in use for the moment (the replace is refused
  with "operation not permitted", "access denied" or "busy") is tried again after a short wait,
  and goes through as soon as the file is free: a build that meets a page reading its manifest
  carries on instead of failing that part. (#918)
- **ASSETS-61** The wait is bounded: after a fixed number of tries, the replace stops and says so in plain words naming no folder or file, so what reaches a page or a
  job's notes holds no path. (#918)
- **ASSETS-65** The waits stop the whole of GameSlate on the PC while they last (the callers cannot
  carry on meanwhile), so one replace waits at most a fifth of a second in all, and the wait really
  lasts the interval it is given. Making the callers wait without stopping GameSlate is a follow-up
  (#918). The asset store's own writes (a map's parts and its manifest) are the exception: they run
  in a build's own worker, where the wait stops nothing, so they wait longer (ASSETS-68).
- **ASSETS-68** The asset store's writes wait up to about 1.1 s in all (the lead measured 148 ms
  for one replace on a real Windows PC with the server busy, which the short wait of a main-thread
  caller would not have covered). The same words fail it after that. (#918)
- **ASSETS-66** The wait is for Windows only. On any other system the same refusals mean a real
  one (no right to the folder, say): the replace fails at once, as it did, with its own error and
  not the words about Windows. (#918)
- **ASSETS-67** A plugin's folder moves (an install, an update, a rollback, a swap with the kept
  version) wait out a folder in use as a file does. When a swap fails part-way it puts the version
  in use back, and what is reported is the first failure, even when putting back fails too. (#918)
- **ASSETS-62** A replace refused for any other reason (the file to move is missing, the disk is
  full) is not tried again and fails as it did, at once.
- **ASSETS-63** The build's manifest files (`manifest.json` and the assets list) are written
  through that replace.
- **ASSETS-64** Every other place the daemon replaces a file that is sent to a page or stays open
  while GameSlate runs (the build's stamps and downloads, the problem log, the saved picture hashes, a
  plugin's install state and its folders) goes through it too; a test lists every other way the
  daemon replaces a file (a rename, a copy over, the promise forms) and, for each, names the store
  and says in a sentence why it is left (the player's yes and no stores,
  and the update files, are left as they are).
