# What GameSlate reads, fetches and sends

Moved here from the README when it was rewritten for players (#313). The short version is in the
README's "Is it safe?" section.

As a project rule, GameSlate does not read the memory of games with anti-cheat (a rule for what
plugins are built, not a check in the code). Apart from the developer command `gameslate drive`, which downloads BizHawk from GitHub on request, the daemon fetches only these, over https from public
addresses (never your local network, redirects included), and sends no data about you or your
games. Every server it fetches from can see your PC's internet address:

- **A plugin you add.** When you look up a URL under the settings' "Add plugin", it fetches that
  URL (a plugin's `manifest.json`, or a zip and the `.zip.sha256` beside it). When you confirm,
  it fetches the zip the manifest names.
- **Updates for plugins you added by a manifest URL.** It re-reads each of those URLs when you open the
  settings (at most once a minute) and, except in the Windows tester build, a minute after it
  starts and then hourly. In the Windows tester build only the check for GameSlate's own updates
  (below) runs on a timer. When a newer
  version installs (by itself if it asks for no new permissions, else after you confirm), it fetches
  that version's zip. A plugin added as a plain zip, and the plugins built into the release, are never
  checked.
- **Files a plugin declares as downloads, when you build its maps.** A plugin may name exact files
  it needs from the web, each pinned by its sha256 and shown among its permissions (adding or
  changing one asks again). The daemon fetches them only when a build for that game starts,
  refuses any whose hash differs, and keeps them in a `downloads` folder in its data folder (on Linux,
  `~/.local/share/gameslate/downloads/`), so each is fetched once. Of GameSlate's own plugins only
  Ship of Harkinian has any, two, one per game, each at the version GameSlate supports:
  Ocarina of Time's source (`codeload.github.com/HarbourMasters/Shipwright/tar.gz/0dc6989…`) and
  Majora's Mask's source (`codeload.github.com/HarbourMasters/2ship2harkinian/tar.gz/99a989d…`).
  The plugin uses them to give the pins it shows their names and requirements.
- **A guide site you save.** When you save a guide's address, the daemon asks that site once
  whether it can be shown inside GameSlate (its frame headers, redirects followed within the
  same public-only rule) and fetches its `/favicon.ico`. Nothing more is fetched from it later.
- **GameSlate's own updates (Windows, with updates turned on).** An https GET of 4 release assets
  on `github.com/Ryandev/gameslate`, about once a day while the switch is on, or when you choose
  Check now or Install now, then the release zip; the first request is always to that address.
  Redirects are followed only to `github.com` under `/<owner>/<repo>/releases/` (so an update
  still arrives if the repositories move to another owner), `objects.githubusercontent.com` or
  `release-assets.githubusercontent.com`; any other page, host, port or `http` is refused. Each
  file is checked against GameSlate's built-in signing key before it is used, so a different
  address never makes a file trusted. The request shows GitHub your PC's
  address, the time and Node's own User-Agent.
- **Never for chat.** The chat goes from each phone or tablet straight to the AI set up on it in
  Settings → Chat AI, with a key kept on that device; the PC relays nothing. Each question sends
  your AI where you are, what you have, your progress, who is nearby, the map's pins, what's in the
  room, the guide's lines about it, your notes from every area, and the last messages of the chat.
  Notes that look like a key are left out, but GameSlate can't spot every secret: don't keep passwords
  or keys in notes.
