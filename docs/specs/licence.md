# Licences

**Decided (the maintainer, 2026-12-27):** GameSlate is GPL-3.0-or-later ("i think gpl-3 for all at the
moment, definetly the core"), and a plugin needn't be: "I dont want plugins to have to be GPL, its a
blob that runs with our code".

| What | Licence |
|---|---|
| The app: the daemon, the web app, `sources`, `drive`, `tools`, the installers | GPL-3.0-or-later, with the plugin exception (`PLUGIN-EXCEPTION.md`), an additional permission under the GPL's section 7 |
| `packages/sdk` and its template, which every plugin's bundle carries or starts from | MIT |
| A plugin | its author's choice; ours are GPL-3.0-or-later from their next releases |
| What was published before this | MIT, as it was |

- **Why not GPL-2 or LGPL:** the app ships Apache-2.0 packages (jsQR, `@jsquash/webp`), which can't go
  into a GPL-2.0-only work and can into a GPL-3.0 one. The LGPL would let a closed program take the
  app in; the exception gives plugins what they need without that.
- **No one else's GPL code in the app.** Only a work's own copyright holders can add a permission to
  it, so a GPL package or a port of GPL code would take the plugin exception away. The dependency
  audit goes on failing on one.

## Criteria

- **LICENCE-01** `LICENSE` is the FSF's text of the GPL, version 3, byte for byte, and the root's and
  every workspace's `license` field says `GPL-3.0-or-later`, but for the sdk's. No rule, lens or skill calls the app, or every plugin, MIT.
- **LICENCE-02** The sdk and its template carry the MIT licence, in their `LICENSE` and `license`
  fields.
- **LICENCE-03** No file the sdk publishes, its template included, imports a file outside
  `packages/sdk` or one of the app's packages, so a plugin's bundle never carries GPL code of ours.
- **LICENCE-04** The Linux archive and the Windows zip (and so its installer) carry `LICENSE` and
  `PLUGIN-EXCEPTION.md`, and the web app's build carries both as text, for Settings → About, the demo
  site and an update on Windows, which replaces only `app\`. The daemon sends them as plain text, and has a device ask again each time:
  only the build's hashed `/assets/` are cached for good.
  The Windows zip also carries `LICENSE` and `PLUGIN-EXCEPTION.md` in `app\`, and the exe's copyright
  line names that one: a 2.4.2 install keeps its MIT `LICENSE` in the top folder after an update.
- **LICENCE-05** A built plugin carries its repository's `LICENSE`, and a release whose zip doesn't
  is never pinned.
- **LICENCE-06** The dependency audit fails on a package under the GPL, version 3 included, and
  `PLUGIN-EXCEPTION.md` says why the app can take none.
- **LICENCE-07** The licence beside the image writer's WebAssembly holds both `@jsquash/webp`'s
  Apache-2.0 and the BSD notice of Google's libwebp, which is compiled into it.
- **LICENCE-08** Work by others in the bundles is credited there: the web app's build, the demo's
  included, carries `THIRD_PARTY_NOTICES.md` as text and it names every such work, the credit of
  the traced N64 pad stays in a bundle a minifier made, and the sdk's npm package carries the
  notices of what it holds.
