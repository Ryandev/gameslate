# The product's display name

The name a person sees is written once per package that shows it, and every place that shows it
reads it from there: the page's title and manifest, the shell's headings, the tray, the landing,
reset and pairing pages, the certificate's name, the installer's texts and the site's header. A
plain refactor (#904): nothing on screen changes.

What is not a display name stays literal, each with its reason in `tests/display-name.test.ts`:
the package scope, `GAMESLATE_*` variables, paths and folder names, the service and command names,
the update address, hostnames, repository links, test fixtures and `docs/`. Running prose that
names the product in a sentence elsewhere is left as it is: only the files the test lists are held.

## Criteria

- **BRAND-01** The web app's name comes from `packages/web/src/brand.ts`; the page's `index.html`
  title and the manifest's `name` and `short_name` equal its `HOME_SCREEN_NAME`.
- **BRAND-05** The home screen and the browser's tab already say Mabel while the pages still say GameSlate: an
  icon keeps the name it was added with. _(the maintainer, 2026-12-28: "ensure all references are updated to
  mabel over gameslate")_
- **BRAND-02** The daemon reads its name from `packages/daemon/src/brand.ts`: the tray, the landing
  and reset pages and the certificate authority.
- **BRAND-03** The site's header and footer read the name from `tools/brand.mjs`; the installer
  script, which can't import it, names the product as it says, held equal by a test.
- **BRAND-04** A hard-coded display name in a listed file fails `tests/display-name.test.ts`, unless
  it is on the test's short allowlist, each entry with its reason.

## Nothing left of the old name

`tools/old-name.mjs` looks for the project's old name, in any case; `tools/old-name-allowed.json`
says what may stay and switches the check on. It is off until the rename is done everywhere.

- **BRAND-06** Once it is switched on, the check (`tests/old-name.test.ts`, and each plugin repo's copy) fails on the old name
  in the text or the name of any tracked file, or any new one git doesn't ignore, giving the file and line.
- **BRAND-07** What may stay is listed with its file, its count and a reason, and may be narrowed to
  quoted words. An entry that no longer fits (a different count, no such file) fails too.
- **BRAND-08** `node tools/old-name.mjs --built <path>` reads a built app, a setup page or an
  installer's folder, names and bytes, where the count must be zero. A file it can't see into (an
  archive, an installer) is a problem too: "compressed: unpack it and check the folder". An installed
  folder's own uninstaller (`unins000.exe`, or the next number) isn't one: its text is read.
- **BRAND-09** A plugin's WebAssembly may import its reads from `gameslate`, as every released plugin does,
  or from `mabel`: the same functions behind both, before and after the rename. A module that asks for any
  other name, or for both, is refused when the plugin loads and again when the module is made, and the
  refusal lists each import that is taken, with its name. `gameslate-plugin validate` fails a module that asks for `mabel`
  in a plugin whose `minSdk` is earlier than the sdk that first took it, naming the version to write; the
  app itself still loads it.

## The gaming PC's move

`tools/move-pc-to-mabel.mjs`, run once on the gaming PC and then dropped with the last old name. Players'
PCs never need it: no one else was given the app under its old name.

- **BRAND-10** With no word it prints each step and changes nothing. With `--go` it stops the old service and
  keeps its file aside; keeps a copy of the build Mabel's deploy writes over; renames the settings, data and
  cache folders, and the test emulators' folder, which keeps a link by its old name; sets the paired devices
  aside, so all pair again and the first screen to open Mabel is the main one, as it says at the end; keeps
  the seven old commands aside, each with a link to its new name; changes the names inside the four start
  scripts; marks the old entry in Steam deleted in ChimeraOS's own file; and has the new service start with
  the PC once it is deployed. It writes none of Steam's own files and deletes nothing. A second run leaves
  the devices paired and named since.
- **BRAND-11** It looks at every step first and changes nothing, saying why and what to do about it, while a
  game runs or nothing can tell, when a new name is taken already, when something isn't as it expects, when
  the service has a folder of settings of its own, or when a shortcut names an old folder, which no link
  covers. Other services and start scripts that name the old one are listed and left alone.
- **BRAND-12** `--back` puts it all back, before or after a deploy: the new service, commands and entry step
  aside, the build GameSlate had returns, and a list of devices paired since is kept beside the old one. A
  start script or Steam entry changed since is left as it is, and it says so and where the old one is.
- **BRAND-13** Stopped at any change, either way, the next run finishes it, and `--back` undoes it. The
  stopped run says that the PC is half-moved, that GameSlate is off, and to run either.
  Held on a made-up home folder. Not seen yet: a run on the PC itself.
