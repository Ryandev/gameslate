# Replacing a file the daemon is also sending

Windows refuses to replace a file that is open, and a file is open while it is being sent to a page.
On a real Windows 11 run (Ship of Harkinian and 2 Ship, a PC page and a phone page open) 161 of 321
parts failed in Ocarina's first build and 128 of 315 in Majora's, each with a raw error naming a
folder; with no page open there were none (#918). The build wrote its manifest by renaming a
temporary file over it, once, with no retry.

Waiting for the file (ASSETS-60 to 68) did not fix it. On the same PC, rebuilding the game last
played with two pages open failed 177 of 391 parts, because the page decides how long a send takes:
two sends of a manifest took 46 and 47 s, against a wait of about 1.1 s. So a file is no longer
open while it is sent (ASSETS-69), and the waits are for what is left: Mabel's own short reads,
and other programs' (a virus scanner, a backup).

## Criteria

### The replace (`packages/daemon/src/config/replace-file.ts`)

- **ASSETS-60** Replacing a file that Windows says is in use for the moment (the replace is refused
  with "operation not permitted", "access denied" or "busy") is tried again after a short wait,
  and goes through as soon as the file is free: a build that meets a short read of its manifest
  carries on instead of failing that part. (#918)
- **ASSETS-61** The wait is bounded: after a fixed number of tries, the replace stops and says so
  in plain words naming no folder or file, so what reaches a page or a job's notes holds no path.
  They say what to do, and never to close another screen: a map's say to build the maps again, and
  that what is built is kept. (#918)
- **ASSETS-65** The waits stop the whole of Mabel on the PC while they last (the callers cannot
  carry on meanwhile), so one replace waits at most a fifth of a second in all, and the wait really
  lasts the interval it is given. That covers a read of the file, which takes milliseconds; it was
  never enough for a send to a page, and need not be (ASSETS-69). The asset store's own writes (a
  map's parts and its manifest) wait longer: they run in a build's own worker, where the wait stops
  nothing (ASSETS-68). (#918)
- **ASSETS-68** The asset store's writes wait up to about 1.1 s in all, room for a read on a PC as
  busy as a build makes it (one replace was measured to need 148 ms). They fail after that, in the
  map's words (ASSETS-61). A longer wait is no fix for a file held open: find what holds it. (#918)
- **ASSETS-66** The wait is for Windows only. On any other system the same refusals mean a real
  one (no right to the folder, say): the replace fails at once, as it did, with its own error and
  not the words about Windows. (#918)
- **ASSETS-67** A plugin's folder moves (an install, an update, putting the working version
  back) wait out a folder in use as a file does. When a swap fails part-way it puts the version
  in use back, and what is reported is the first failure, even when putting back fails too. (#918)
- **ASSETS-62** A replace refused for any other reason (the file to move is missing, the disk is
  full) is not tried again and fails as it did, at once.
- **ASSETS-63** The build's manifest files (`manifest.json` and the assets list) are written
  through that replace.
- **ASSETS-70** The build's manifest files (`manifest.json` and the assets list) are written
  compact, with no indenting, and a page or the daemon reads an older indented file and a compact
  one alike. The sdk's writer lists every part as it lands unless it is given a gap, so the demo
  in the browser, which never finishes its session, lists each part as before. (#1235)
- **ASSETS-71** While parts finish, the daemon's build writes those two files at most once a
  second, by the monotonic clock, the first part's write at once (the Map draws a place while the
  rest build, MAP-52); parts finishing in between are written with the next write. (#1235)
- **ASSETS-72** The files are always written whole at the end of a build and when one stops
  (cancelled or failed), so a build stopped midway lists every part finished before the stop, and a
  restarted build skips them. A write that fails leaves the files due, not written. A process
  killed outright loses at most the last second of listed parts: their stamps are saved, but a
  restart counts a part as built only once its places are listed, so it builds them again. (#1235)
- **ASSETS-73** A part whose write was held back by that gap is listed when the gap ends, by one
  timer armed for it, even if no part follows; the timer never keeps Mabel running and is
  cleared when the build ends. (#1235)
- **ASSETS-74** An open page is told of a part's places only once the lists that name them are
  written: after the write that lists the part, or the trailing write that ends the gap, never
  when the part lands while its write is held back. So the page's last word after a build's
  parts comes after the list holding every one of them. (#1235)
- **ASSETS-75** A part of a build that was stopped only because other programs had the PC (its time ran out before
  Mabel's thread had worked that long: for the load of the plugin's code all of its 10 seconds, for a part half of its
  10 minutes) is not a failure. The first time it stays in front, for it may be the place the player is in; after that
  it goes behind the parts still to build, so it holds up no other. It is tried again in the same build, by one
  builder alone once the others are done, and the page names it neither as failed nor as being built meanwhile. A part that
  failed by itself, or used its time up, is not tried again. _(the lead, 2027-01-01)_
- **ASSETS-76** While the PC stays too busy the build waits longer before each try: 5 seconds, 15, 30, 60, then 120. A
  part that works starts that row again. After the last try what is left fails as "the PC was too busy to build it",
  and the next build makes only those. The load of the plugin's code that lists the parts waits the same way. A cancel
  ends a wait at once, and so does the game quitting that a build went gently beside.
- **ASSETS-77** A sandbox that switched itself off is let go of once and never used again, also when the next one can't
  be opened: the part after it opens one of its own. Why: one such failure made every later part of that thread fail
  at once, "Lifetime not alive" (223 parts of 245, 2027-01-01).
- **ASSETS-78** After a build in which a part failed, everything an earlier build made that this one didn't list stays: its
  places, pictures, chapter titles and lists. The next build of the whole game with nothing failed drops what it doesn't
  list. Until then the same build run again adds nothing, and the record still names the code that built the maps before
  (SETTINGS-46). **The exception: pictures in the other format.** When this build's pictures are in another format than
  the earlier index's (MAP-118), the earlier lists are not carried over (their files are in the other format, and the
  index names files of one format only): only what this build lists is listed, though the earlier places stay in the
  places index. Walk data found bad once the lists are written is ASSETS-79.
  _(#1573: on 2027-01-02 a build of Xenogears read the wrong disc, 76 of 140 parts failed, and its World Map, chapter
  titles and Deathblow list, never listed, were gone)_
- **ASSETS-79** Walk data found bad once the lists are written (a floor whose links lead nowhere, MAP-14) fails its part
  like any other, and a run it fails drops nothing an earlier build made (ASSETS-78). The lists that replace the
  earlier ones are written only after that check, so a run that fails there has written only lists that add. A run that
  may replace judges only the walk data of its own places and parts (written this run, or kept as up to date), never
  what the lists still hold of an earlier build that this one no longer makes: an upgrade that drops a floor's walk
  data builds clean. An earlier build's places are left to the run that made them. (#1607)
- **ASSETS-80** `mabel extract-assets <game> --part <id>` (repeatable, with `--input`, `--input-dir` or the offered
  folder) builds only the named parts, a developer's ask: the run is partial, so it drops nothing an earlier build made,
  and its count is of those parts. A part the plugin doesn't list stops the run before anything is written, naming it.
  It fails only the parts asked for: another part's bad walk data is left to the run that built it, though the walk data
  is judged on everything, for a link may lead to a floor of another part. A part that draws the floorplan of one not
  asked for uses its file when that part is up to date, and when it is not the failure says to name the parts with
  `--part`. The maps are recorded as built (their first time and code) only once this code holds a stamp for every part
  the plugin lists, so one part into an empty folder isn't read as a built game. A build whose pictures are in another
  format than those of the parts not asked for (MAP-118) is refused before that part is written, saying the whole game
  must be built: the index names files of one format only and would drop their pictures. (#1607)
- **ASSETS-64** Every other place the daemon replaces a file that is sent to a page or stays open
  while Mabel runs (the build's stamps and downloads, the problem log, the saved picture hashes, a
  plugin's install state and its folders) goes through it too; a test lists every other way the
  daemon replaces a file (a rename, a copy over, the promise forms) and, for each, names the store
  and says in a sentence why it is left (the player's yes and no stores,
  and the update files, are left as they are).

### The send (`packages/daemon/src/http/static-files.ts`)

- **ASSETS-69** A file sent to a page is read whole and closed before the first byte goes out, so it
  is not open however slowly the page takes it, and a build can replace it meanwhile; the page still
  gets the whole of the file it asked for. `Content-Length` is the number of bytes read, a file gone
  by then is a 404, and any other failed read is logged on the PC and answered 500 with no file
  named. (#918)
