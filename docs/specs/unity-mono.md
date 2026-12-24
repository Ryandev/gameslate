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

### The library

- **MONO-04** A library the attached process has loaded is found by its file name: its base address
  and its build id, read from the library as it is loaded. One that isn't loaded is none.
- **MONO-05** Mono is read only when the build id that names its exact version (its own, or, where
  Unity's library has none, that of `UnityPlayer.so` beside it) is one GameSlate has a layout for.
  Another is refused, naming the library and the build id; no nearby layout is tried.
- **MONO-06** Each layout's offsets agree with that library's own code (its accessor functions), or,
  for the few that none shows, with objects of known values made by that library. _Held by a test run
  by hand with the library (`UNITY_MONO_LIBRARY`), since it can't be committed._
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
   As it stands it can't see two things the newer Mono does. Both are required before an entry for it
   goes in, so extend the check first:
   - **A class looked up before the host sets it up**, then again after. That Mono may count a class's
     methods only as it makes the method table, so a count kept from the first look would give a
     method's address as the statics. The host sets up every class it
     compares before the reader starts.
   - **A field inherited from a generic instance** (a class whose parent is a `Name<…>`). The check asks
     each class only for its own fields, so a wrong field count there would pass.
6. **The game.** The plugin then pins the program and the game code. Proton needs more: a PE library
   in `findModule`.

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
- **Not built:** structs by name, Windows and Proton games (a PE library), IL2CPP
  games (no Mono), and Unity's newer Mono (`libmonobdwgc-2.0.so`), which is recognised and refused
  until its layout is measured: Unity 6's structs are known from source only (MONO-16).
- **Built before the playthrough probe** that #297 waits for, at the maintainer's request
  (2026-12-23). Until it passes, no plugin ships a position read this way.

## Credits

Class cache, runtime info and next-class offsets were found on the game's own library, and agree with
those the [`asr`](https://github.com/LiveSplit/asr) crate (Apache-2.0 or MIT) measured for Unity
2017.4. No code was ported.
