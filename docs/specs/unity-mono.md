# Unity games on Mono, read by class and field name

Asked by the maintainer (2026-12-23, #297): Hollow Knight: Silksong and games like it, starting with
Blasphemous. A Unity game written in C# keeps its state as Mono objects. Where a field sits is worked
out by Mono while the game runs, so there is no fixed address to pin: a plugin names the class and the
field, and the core finds them. In the core, not the plugin, because reads are the cost (a lookup takes
about 10,000, at 30 to 230 µs each through the sandbox) and because every Unity plugin needs the same
reader.

## How it works

- **The game is recognised by its own code too.** A Unity program can be the stock player, the same
  file in many games, so its build id doesn't say which game runs. A build in the plugin's manifest
  gives `gameCodeSha1`, the sha1s of the `<program>_Data/Managed/Assembly-CSharp.dll` it was checked
  on (a patch can change the code and keep the program), and the core checks it before the plugin
  gets anything, as it checks a console game's image (SETTINGS-49).
- **`memory.mono.find(query)`** (sdk 0.29.0) takes a group of classes in one call: each by assembly,
  namespace and name, with the instance and static fields wanted of it. A class inside another is
  named by its path, `Outer/Inner` (sdk 0.31.0). It answers one of:
  - `found`: each instance field's offset in its object, each static field's address, and where this
    Mono keeps a string's and an array's length and contents;
  - `waiting`, with what for: Mono lists a class only once the game uses it;
  - `refused`, with why.
- **`memory.readMany(addresses, byteLength)`** reads the same number of bytes at each of many
  addresses in one crossing: a thousand map cells' "revealed" bytes are one call, not a thousand. It
  is made of the core's own `read`, so console games have it too.
- The plugin follows pointers with `read` and `readMany`, and calls `refreshMappings` when one it
  followed can't be read (the game's heap grows), as every native game's plugin does. Both new members are optional in the contract: older cores have
  neither.
- **The reader** (`packages/sources/src/mono/`) knows one layout per Mono library, by its build id. It
  gets the library through `MemoryReader.findModule(name)`, each OS's own.

### Where an object stands

A script's own fields are Mono's; where its object stands is not one of them. Unity keeps that in its
own (native) memory, so a pack could place only what happens to note its position in a field (#502).

- **`readUnityPlaces(memory, found.native, objects)`** (sdk 0.34.0) takes the managed addresses of
  components (scripts, enemies, controllers) and says of each: `at`, with x, y and z in the scene;
  `destroyed`; or `unread`, with why, which is "not now": the plugin calls `refreshMappings` then, as
  for any pointer it follows. For an engine it doesn't know it is `refused`.
- **The way there:** the object's `m_CachedPtr`, its GameObject, the first of its components (always
  the transform), the tree of transforms it is in and its number there. A tree keeps three lists by
  that number: each one's place in its parent, its parent's number, and the transform itself. The
  place in the scene is the object's own, scaled, turned and moved by each parent in turn.
- **Whether it can be seen** (`seen`, sdk 0.34.0) comes with each place, three facts of the
  engine's: `active`, its GameObject and every parent are switched on; `renderer`, whether it is
  enabled, when the object asked for is itself a renderer (`none` when it isn't); and `alpha`, how clear a
  sprite's colour is. A script and its picture are often on different objects, so a pack asks for
  the renderer the script keeps (Blasphemous' `Entity` has a `SpriteRenderer`), in the same call.
- **It is a function of the sdk over `readMany`**, run in the plugin, not a new call into the core.
  The core adds only where this build of Unity keeps those things (`native` in a `found` answer).
- **The layout is the engine's** (`unity-layouts.ts`), by the build id of the file that holds it:
  `UnityPlayer.so`, or the program itself where there is none, as in Blasphemous for Linux; for Windows
  `UnityPlayer.dll`. A library is loaded at another address each time, and its tables of classes (which say
  what is a renderer) move with it, so the core adds where it is before it hands them over.

## Criteria

### Which game it is

- **MONO-01** A build that gives `gameCodeSha1` is matched only when the game's code beside the
  program has one of its sha1s. Until it is known the player is told it's being checked. With another, the
  next plugin that reads the program is tried, and when none fits, the player is told the game isn't
  one a plugin reads and nothing of it is opened.
- **MONO-02** A program with a `<program>_Data` folder beside it, native or under Proton, is matched
  only by a build that gives `gameCodeSha1`. Game code that is missing or can't be read is refused,
  never matched by the program's build id alone. The folder is found in any case, and `UnityPlayer`
  beside a program says it is Unity's too. (A folder the core can't see at all, such as a
  Flatpak's own, looks like a program without one.)
- **MONO-03** The permission for the build names its game code, and an update that pins another
  asks for that permission again.
- **MONO-32** A known program with game code that isn't pinned is told to the player as the game in a version
  that isn't supported (SHELL-32), when the program has the name of a game a plugin reads (its
  `executableHints`), and as the Linux or the Windows version, whichever was found (SHELL-72). Under any
  other name it stays a game no plugin reads, since the stock player is in many games (the lead,
  2026-12-29).

### The library

- **MONO-04** A library the attached process has loaded is found by its file name: its base address
  and its build id, read from the library as it is loaded. One that isn't loaded is none.
- **MONO-26** A Windows library, in a game under Proton, is found the same way. Its build id is the GUID of
  its own PDB, read from its headers in memory; a header that can't be read yet, or a part
  of the way there (the DOS header, the debug directory, the record) that is still all zeros, is waited
  for, never taken for a library without an id. That is one that names no debug directory, or whose
  directory is filled in and lists no such record.
- **MONO-05** Mono is read only when the build id that names its exact version (its own, or, where
  Unity's library has none, that of `UnityPlayer.so` beside it) is one GameSlate has a layout for.
  Another is refused, naming the library and the build id; no nearby layout is tried.
- **MONO-06** Each layout's offsets agree with that library's own code (its accessor functions), or,
  for the few that none shows, with objects of known values made by that library. _Held by a test run
  by hand with the library (`UNITY_MONO_LIBRARY`), since it can't be committed._
- **MONO-27** Unity 6000.0.61f1's `mono-2.0-bdwgc.dll` has a layout of its own, and everything asked of the
  older one holds for it. Another build of that library is refused, and nothing of it is read.
- **MONO-28** In a game under Proton the file that holds the engine is `UnityPlayer.dll`: a refusal names it
  and its build id, never the program's. One with no layout has `native` refused
  while the classes are still answered.
- **MONO-30** Unity 2017.4.40f1's Windows `mono.dll` has a layout of its own, beside the Linux library of the
  same Unity, and everything asked of that one holds for it.
- **MONO-31** So has its `UnityPlayer.dll`: where things stand and whether they can be seen is answered there as on
  Linux, wherever the DLL was loaded.
- **MONO-29** In a running game under Proton, a query is waited for while the game starts and then found,
  what it leads to is what the game's screen shows, and no class the game's code has is missing. An
  unfinished one whose last name another class shares is counted apart, as unsure.
  _Held by a test run by hand (`UNITY_MONO_GAME`), since a game can't be committed._
- **MONO-16** Structs worked out from Unity's source, before anyone has the library, are what the
  compiler makes of that source, by a way that gives a measured library's layout too. They are no
  layout by themselves: every game on that Mono is refused until its own library is measured. _Held by
  a test run by hand with the source (`UNITY_MONO_SOURCE_OLD`, `UNITY_MONO_SOURCE_6000`)._

### Finding classes and fields

- **MONO-07** A class is found by assembly, namespace and name, and an instance field by name, its
  parents' fields among them; the class's own wins over a parent's of the same name. A static is
  asked of the class that declares it. A nested class is never
  taken for a top-level one of its name.
- **MONO-17** A class inside another is found by its whole path, `Outer/Inner`, with the outermost one's
  namespace, however deep it is. It is never taken for one of its name inside another class, and a path
  that stops short, or skips a class, finds nothing. Everything above and below holds for it as for a
  top-level one.
- **MONO-08** These are `waiting`, each named: the library or an assembly not loaded yet, a class not
  used yet, one Mono hasn't finished making (its own flag says so, on it and each parent), and the
  statics of a class not set up yet. The next call looks again, in memory mapped since too. A lookup
  that isn't done says it is still looking, not that a class is missing.
- **MONO-09** Refused by name: a field a finished class doesn't have; an instance field asked for as
  a static, or a static as an instance field; a constant or a per-thread static, which have no one
  address (which it is shows only once the class is set up); and a struct, whose fields sit elsewhere inside another object.
- **MONO-10** Once found, the same query is answered without reading the game again.
- **MONO-11** One call stops after 2,000 reads or 50 ms and says `waiting`; the next goes on where it
  stopped, so the biggest query allowed is answered, and starts its search again if Mono has rebuilt the class table meanwhile.
  A class a query names is checked at most once in a call, however many queries name it, so names
  that many classes share (`<>c`) don't use the call's reads up on a class that isn't finished.
  A parent that isn't finished is read again for each child class that reaches it, within the
  same read cap.
- **MONO-12** Whichever read fails, and whichever changes under it, a lookup gives the right offsets
  or `waiting`, never wrong ones. What can't be Mono's (a list that doesn't end, a count past its
  bound) is `waiting` too: it is what a change half made looks like.

### Reading many

- **MONO-13** `readMany` gives each address's bytes, or null for that address alone when it can't be
  read. It takes at most 4,096 addresses and 16 MB in all, counted against the plugin's read budget
  before the first is read.

### Where an object stands

- **MONO-18** A `found` answer says where the engine keeps things only for a build of Unity GameSlate
  has a layout for, by the build id of the file that holds the engine. For another it says why not,
  naming the file and the build id; no nearby layout is tried, and the classes are answered as ever. While that file can't be read yet the whole answer is `waiting`, as for the other files a lookup needs. On a
  core that says nothing of it, asking for places is `refused` too.
- **MONO-19** Each layout, and the sum itself, agree with that engine's own code: its functions, run on
  objects of ours, say the same places, and the same of what can be seen (MONO-23). _Held by a test run by hand with the engine
  (`UNITY_ENGINE`), since it can't be committed._
- **MONO-20** An object's place is its own through each parent out to the last, whatever order their
  numbers are in, and each object asked for gets its answer in its place in the list.
- **MONO-21** No wrong place, but for the one case under "Decided here": a destroyed object is `destroyed`, and `unread` is one with a read that
  fails, with no GameObject, whose number the tree gives another transform, whose way there changed
  while it was read, or whose place is no finite number. The others in the call are still told.
- **MONO-22** A call ends: at most 4,096 reads, 32 parents, and parents that go round are left at the
  first repeat. Past the reads, every object not answered yet is `unread`, and says to ask for fewer: about 186 objects three parents deep fit.
- **MONO-23** Each object that stands somewhere says whether it is switched on with all its parents,
  whether it is enabled if it is a renderer, that it isn't one if it isn't, and a sprite's alpha.
- **MONO-24** None of it is guessed. A core that says nothing of it, a read that fails, a byte that is
  neither on nor off (the engine has not worked it out) and an alpha that is no number are `unknown` (`null`
  for alpha), and cost neither the place nor another object's answer. An object destroyed while it was
  read is `unread`.
- **MONO-25** It takes at most four reads an object and three crossings a call. Places come first:
  when the call has too few reads left for both, what can be seen is `unknown`.

### What is said

- **MONO-14** A refusal is final for that query (an unknown library, for the session), and neither
  ends the plugin's session nor is an error. The core writes it, and what is being waited for, to the
  plugin's log, once per change, at most 500 characters.
- **MONO-15** No answer or log line of a lookup holds a file's path or anything read from memory but
  a build id.

## Bounds

- **2,000 reads a call.** A read takes the host 5 to 30 µs (measured in the test host, where a whole
  lookup of four classes took 1,077 reads and 34 ms), so 10 to 60 ms: a quarter at most of the 250 ms a
  plugin's call may take. A bigger game's lookup spreads over the next polls.
- **50 ms a call**, on the monotonic clock (`clock.ts`), for when reads are slower than that. The
  plugin keeps 200 ms for itself, and the core stays far below the 500 ms at which a call is
  taken as the plugin's fault. A poll comes every 200 ms, so a lookup takes at most a quarter of it.
- **4,096 addresses a `readMany`**: four times Blasphemous's map, and about 40 ms of host reads.

- **4,096 reads a `readUnityPlaces`.** An object takes 10 reads and 3 for each step to the outermost
  parent, itself included: 40 enemies with three parents each take 880 reads in 16 crossings, and
  up to 160 more in 3 for whether they can be seen (not timed). The first 880
  reads are about 1 ms on the gaming PC (530 took 0.5 ms in the running game, 2026-12-25), and the rest
  about 7 ms in the sandbox on the dev laptop, of the 250 ms a call may take.

At most 8 different queries a session, of 32 classes, 64 fields each, in 64 KB of JSON; names are
ASCII letters, digits and ``_.<>`$|-``, with a `/` between a class and the one inside it, up to 128
characters. Walks end at 500 assemblies, 65,536 rows and 65,536 classes in a table, 32 parents, 4,096 fields a class, 512 bytes a name.

## Adding a Mono library

One entry in `mono-layouts.ts`: which library, whose build id names it, and its offsets. Unity 6
(Hollow Knight: Silksong) needs one for `libmonobdwgc-2.0.so`: its structs are there already
(`UNITY_6000_0_STRUCTS`, from source, below), so only the build id and the assembly list are missing,
then the proof. With a copy of the game:

1. **Identity.** `readelf -n libmonobdwgc-2.0.so UnityPlayer.so`. Unity stopped giving the library a
   build id after 2019.4 (`asr`'s finding), so `UnityPlayer.so`'s names the version: `identity` says
   which file it was.
2. **What the library shows.** `objdump -d --disassemble=<name>` of `mono_class_get_name`,
   `_namespace`, `_parent`, `_nesting_type`, `_image`, `mono_field_get_name`, `_offset`, `_flags` and
   `mono_assembly_get_image`: each is one load, and its displacement is the offset. The first load of
   an address in `mono_assembly_foreach` is the assembly list.
3. **What it doesn't show**, started from `asr`'s nearest measured entry (Linux 2021.2): the class
   cache, its size and rows, next class, runtime info, the field count (a generic instance has none of
   its own there: `genericInstance`) and the flag for a finished class (`mono_class_init` tests it first).
4. **Statics.** There they follow the class's method table, so the entry says `after-methods` with
   where the table starts and where its length is kept. Unity 2017's old Mono has one slot.
5. **Prove it.** Run the check of MONO-06 with `UNITY_MONO_LIBRARY`, `UNITY_MONO_MANAGED` (the game's
   `Managed` folder) and `UNITY_MONO_ETC`: it starts that library in a program of
   ours (`testing/mono-host.c`), and compares the reader's answer for every class of two assemblies, a
   string and an array with Mono's own. It must pass whole. The entry above did on 2026-12-23.
   It holds two things of the newer Mono too:
   - **A class looked at before the host sets it up**, then again after. That Mono may count a class's
     methods only as it makes the method table, so a count kept from the first look would give a
     method's address as the statics.
   - **A field inherited from a generic instance** (a class with a `Name<…>` among its parents), whose
     field count is kept elsewhere.
6. **The game.** The plugin then pins the program and the game code. Check it on the running game
   too (below).

**A Windows library, for a game under Proton**, takes the same steps with these differences:

- **Identity** is the GUID of the library's own PDB, which the core reads from its headers:
  `UnityPlayer.dll` isn't needed to name it.
- **The structs** are not Linux's: from `parent` on, a class's fields sit 8 bytes later.
- **The proof** needs the host built for Windows, and Proton to run it. Build `testing/mono-host.c` with a
  Windows C compiler (`zig cc -target x86_64-windows-gnu`), and set `UNITY_MONO_HOST` to a program that
  takes the host's four arguments, turns the paths into Windows ones (`Z:\...`), runs the host with them in
  a copy of a Proton prefix, passes its output and input on, and stays its parent. Proton's
  `runinprefix` sends a program's output to its log (`PROTON_LOG`), so the program reads it from there.
  Unity 6000.0.61f1's passed whole on 2026-12-29, and so did 2017.4.40f1's `mono.dll`.

### On a running game

`mono-game.test.ts` (MONO-29) starts a game, waits for it with the reader, and compares what a query leads
to with what its screen shows. `UNITY_MONO_GAME` names a JSON file, kept with the game and never committed:

- `command`: what starts a **copy** of the game's prefix and save, silent and without a network, and ends
  it when told to. The test must be its parent: Linux lets a process read only what it started.
- `library`, and `classes`: a file of the classes in the game code's own metadata, one a line as assembly,
  namespace and name with tabs between.
- `query`: a `MonoQuery`. `reads`: by name, a `path` (`key.static`, then `key.field` of what each step
  points to), `as` (`string`, `int32` or `floats`, an array's first ones) and `want`, what the screen shows.
- `waitMs`: how long to look for it, while a boot recipe loads the save.

### Adding an engine

One entry in `unity-layouts.ts`, for `readUnityPlaces`. The engine's functions for C# are named in it
even when it is stripped: `strings` finds `UnityEngine.Transform::INTERNAL_get_position` (newer
versions: `get_position_Injected`), the one pointer to that text is a row of a table of names, and the code that walks
that table names the table of functions beside it.

1. **`Component.get_transform`**: four loads give `cachedPointer`, `gameObject`, `components` and
   `firstComponent`.
2. **`Transform.get_position`**: it loads `tree` and `index`, then calls the sum, which loads
   `places` and `parents` and shows a place's size and parts, and the end of the parents.
3. **The function that links a tree** (it writes `tree` and `index` into each transform of a list):
   where it takes the list from is `transforms`.
4. **Whether it can be seen.** `GameObject.get_activeInHierarchy` loads `active`. `Renderer.get_enabled`
   calls through the component's first word, the table of its class: the function it reaches
   loads `enabled`, and every table in the engine that holds that function there is one of `renderers`.
   The sprite's is the one whose loader names `m_FlipX` and whose constructor sets the colour that
   `SpriteRenderer.get_color` loads, with `alpha` last. In a library the tables move with the
   file: give them from its start, with `kindsFrom: 'the file'`, and the core adds where it is loaded.
   The same function can sit at another place of the table on Windows (0xe0, not 0xe8, in 2017.4).
5. **Prove it:** give the functions' addresses to `unity-library.test.ts` and run it with
   `UNITY_ENGINE`. It maps the engine into a program of ours (`testing/unity-host.c`), has the engine link
   40 trees, place 1,920 objects and switch them on and off, and compares. That host maps a program linked to fixed
   addresses, or a `UnityPlayer.dll` where it asks to be: its functions are called the Windows way, so it
   needs neither Windows nor Proton. A `UnityPlayer.so` is loaded with `dlopen` instead, which has to be added first. A newer engine
   that reaches a place another way needs its own steps in the sdk, not only numbers.

### From Unity's source

The structs, but not the build id nor the assembly list, can be had without the game: Unity publishes
its Mono (`Unity-Technologies/mono`), with tags for the newer Unity versions. `mono-source.test.ts`
compiles a program of ours (`testing/mono-source/`) against its headers and compares what `offsetof`
says. The 6000.0 tags' runtime is under MIT; the `unity-2017.4` branch's is under the LGPL or a
commercial licence. Only offsets, which are numbers, are taken from either: none of the source is
committed or shipped, and none of its build scripts run.

```bash
git clone --depth 1 --filter=blob:none --sparse -b 6000.0.50f1 https://github.com/Unity-Technologies/mono <folder>
git -C <folder> sparse-checkout set mono        # for the branch unity-2017.4: mono eglib
UNITY_MONO_SOURCE_OLD=<2017.4> UNITY_MONO_SOURCE_6000=<6000.0> yarn vitest run packages/sources/src/mono
```

Checked 2026-12-24: `unity-2017.4` gives the whole of what was measured on Blasphemous's library, and
2021.2.0f1 what `asr` measured on Linux. 6000.0.0f1, .50f1, .61f1 and .87f1 all give the same.

- **The switches**, each tried on 6000.0.50f1: netcore moves an assembly's image and the class table by
  8 bytes, and Unity's Linux player build (`external/buildscripts/build.pl`) doesn't turn it on. Big
  arrays, the small config, no remoting, and COM in or out move nothing read here. (Big arrays would
  make an array's length 8 bytes in the same place.)
- **Windows' Mono differs**: its compiler packs bit fields another way, so the class's fields from
  `parent` on sit 8 bytes later. A layout is for one system's library, never both.

## Security design (`.claude/rules/security-design.md`)

**No new data leaves the PC, and a plugin reaches less than before.** `find` and `readMany` answer the
plugin in its sandbox, about the one process it is attached to, which it can already read whole
through `read`. What was missing was which game that process is: MONO-01 and 02 close it, for IL2CPP games
too, which are refused. The other
checks before attaching are untouched (launched through GameSlate, the player's consent, never-read
programs).

| What crosses | From, to | Who controls it |
|---|---|---|
| Assembly, class and field names; `readMany`'s addresses and length | plugin to core | the plugin: hostile, checked by schema |
| Which file the core hashes | nobody asks for it: a fixed name beside the program the OS says runs | the core and the player's install |
| Offsets, static addresses | core to plugin | the game's memory: numbers the plugin could work out itself |
| `waiting`'s names | core to plugin and its log on the PC | the plugin's own names, handed back; never a report or a notice |
| `refused`'s reason | core to plugin and its log on the PC | the core's words, a library name from the core's list, a build id, the plugin's own names |

- **Bounds.** Every read goes through `MemoryReader.read` with its range check, and every walk ends
  (above), so a game's broken or hostile memory can't loop the core.
- **Budget.** The sandbox's clock can't stop the core's own work inside a call, so `find` stops
  itself (MONO-11), well short of the 250 ms at which a plugin is switched off. A plugin that calls
  it over and over is stopped by its own clock between calls, as with `read`. What is kept grows with
  the game's classes and the 8 queries, not with what a plugin asks. `readMany` counts every byte.
- **Where an object stands is no wider reach** (#502). `readUnityPlaces` is code in the plugin's own
  sandbox, over `readMany`: the same process, the same range check, the same byte budget, and no new
  call into the core. A plugin could do it all with `read` today, had it the numbers. What is new:

  | What crosses | From, to | Who controls it |
  |---|---|---|
  | The layout's numbers: 12 for places, 15 for what can be seen | core to plugin | the core: constants, the same for every player |
  | The reason for none | core to plugin | the core's words, a file name from the core's list, a build id |

  The plugin's log can gain one fixed line of the core's ("waiting for UnityPlayer.so to be readable"); nothing goes to a report or off the PC by it. The places are the game's own numbers,
  and leave the sandbox only in the state a plugin already sends. Its own bounds (MONO-22) guard
  against a misread, not a hostile plugin: that one is held by the read budget and the sandbox's clock, as before.
- **A nested class is no wider reach**: it is in the same process, listed in the same table, and
  found under the same permission and bounds. What tells it from another is where Mono says it is
  nested, followed only as far as the path asked for is long.
- **No file is opened for a lookup**: the library's build id is read from the mapped library.
- **Problem records** get two new hook names, both the core's own (`HOST_HOOKS`).

## Decided here

- **The library's exported symbols aren't read.** One layout per exact library already holds
  everything they would lead to; only MONO-06's check needs them, and it parses the file itself.
- **The game code is hashed as a file, beside the program**, not in the game's memory: it has to be
  known before the game is opened. In the test host the loaded copy is byte for byte the file.
- **`List<T>` of objects** is laid out as its definition, `` System.Collections.Generic.List`1 `` in
  `mscorlib`, which can be asked for by name (checked in the test host). A list of structs isn't.
- **A place is read while the game runs on**, which nothing here can stop. What is checked again at the
  end is the way there. The places of one object and its parents are read one after the other
  in one call, within microseconds, so a frame drawn in between can put it a frame's step off.
  One case is left: an object given a new parent keeps its place by the game
  writing two things, and a read that falls between the two and ends before the second would mix them.
- **Seen in the running game** (2026-12-25, a copy of Blasphemous with no Steam, network or saves, a
  recipe of presses written beforehand): the player's native place against the controller's own
  `m_prevPos`, five times a second through two rooms. Standing still they agree to about 0.01 units,
  walking to 0.1 and jumping to 0.2, as the field is the step before. At a doorway they were 0.8 apart
  in six samples, both standing still, and agreed again after: most likely the game stands the
  player on the door's mark without the controller. No enemy with such a field was met, so an
  enemy's place has no second witness yet.
- **`seen` is what the game set, not what the screen shows.** An object behind another, off the camera,
  or drawn with a clear picture or material still says `on`. The engine also keeps whether a camera
  drew it (`isVisible`): left out, since it only says whether the object is in the camera's view.
- **A renderer is known by its class's table**, a word the engine reads itself on every call, and only 11
  tables are taken for one. A renderer is looked for only at the address asked for: searching an
  object's other components, or its children, would cost reads for each and could pick the wrong picture.
- **`seen` has not been watched in a running game yet**: it is held by the engine's own code (MONO-19).
  The first run also counts the `unknown`s: where the engine's code was read, it works `active` out again
  as soon as it resets it, but not every place that resets it was read.
- **Not built:** a GameObject's own address (ask for one of its components), rotations, and what a UI element's place means on screen.
- **Not built:** structs by name, games on Windows itself (`findModule` is refused there), IL2CPP
  games (no Mono), and Unity's newer Mono for Linux (`libmonobdwgc-2.0.so`), which is recognised and refused
  until its layout is measured: Unity 6's structs there are known from source only (MONO-16).
- **Under Proton**, one library is read: Unity 6000.0.61f1's (MONO-27). Its engine has no layout, so
  `readUnityPlaces` is refused there: a plugin takes a place from the game's own fields.
- **Built before the playthrough probe** that #297 waits for, at the maintainer's request
  (2026-12-23). Until it passes, no plugin ships a position read this way.

## Credits

Class cache, runtime info and next-class offsets were found on the game's own library, and agree with
those the [`asr`](https://github.com/LiveSplit/asr) crate (Apache-2.0 or MIT) measured for Unity
2017.4. A GameObject's components agree with those it measured for Unity 2017.3; how places are kept and
added up was read off the engine itself. No code was ported.
