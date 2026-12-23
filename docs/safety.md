# What GameSlate reads, fetches and sends

Moved here from the README when it was rewritten for players (#313). The short version is in the
README's "Is it safe?" section.

GameSlate never reads the memory of games with anti-cheat. The daemon fetches only these, over
https from public addresses (never your local network, redirects included), and sends nothing
about you or your games:

- **A plugin you add.** When you look up a URL under the settings' "Add plugin", it fetches that
  URL (a plugin's `manifest.json`, or a zip and the `.zip.sha256` beside it). When you confirm,
  it fetches the zip the manifest names.
- **Updates for plugins you added by a manifest URL.** It re-reads each of those URLs a minute after
  it starts, then hourly, and when you open the settings (at most once a minute). When a newer
  version installs (by itself if it asks for no new permissions, else after you confirm), it fetches
  that version's zip. A plugin added as a plain zip, and the plugins built into the release, are never
  checked.
- **Files a plugin declares as downloads, when you build its maps.** A plugin may name exact files
  it needs from the web, each pinned by its sha256 and shown among its permissions (adding or
  changing one asks again). The daemon fetches them only when a build for that game starts,
  refuses any whose hash differs, and keeps them in `~/.local/share/gameslate/downloads/`, so
  each is fetched once. Of GameSlate's own plugins only Ship of Harkinian has one: Ship of
  Harkinian's own source at the version GameSlate supports
  (`codeload.github.com/HarbourMasters/Shipwright/tar.gz/0dc6989…`, about 11 MB), which gives
  Ocarina of Time's chest and Gold Skulltula pins their names and requirements.
- **Never for chat.** The chat goes from each phone or tablet straight to the AI set up on it in
  Settings → Chat AI, with a key kept on that device; the PC relays nothing.
