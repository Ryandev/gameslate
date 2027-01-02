# What Mabel reads, fetches and sends

The exact, complete facts behind the short answers in the README's "Security" and in the site's
FAQ. What we promise, and what holds each promise, is in [PRINCIPLES.md](../PRINCIPLES.md).

## What it reads

Mabel only reads the game you play. It never writes to a game's memory, files or saves.

- **On Linux** it opens the game's memory for reading only, and only that of a game you started
  through Mabel.
- **On Windows** it asks Windows for the right to read and look at the program, and for no other. It
  opens only RetroArch and DuckStation, and the PC games on Mabel's own list, once you've said yes
  to that game.
- **To build maps** it reads the game files it lists when it asks you, once you've said yes.
- **One exception, for developers:** `mabel drive`, which tests plugins. It can press keys into a
  window, send RetroArch a command, pause a program, write to the memory of an emulator it starts
  itself, and put a save into an emulator's own profile. It does nothing unless you type it, and it is
  not in the builds players install, from the release after 2.4.2 on
  ([PRINCIPLES-14](specs/principles.md)).
- **Anti-cheat:** as a project rule, none of Mabel's plugins is for a game with anti-cheat
  ([which games we support](which-games.md)). That is a rule for which plugins are built, not a check
  in the code.

## What it fetches

This is every fetch we know of. All go over https, from public addresses only (never your local
network, redirects included), and none sends data about you or your games. Every server it fetches
from can see your PC's internet address, as with any download.

- **The game plugins you chose when installing.** When it starts, Mabel fetches each one it doesn't
  hold yet, from that plugin's own release on GitHub, and refuses one that doesn't match the
  fingerprint Mabel carries. If the network is down it tries again up to five times over about an
  hour and a half, and again at its next start. A plugin of ours that you add or update later in
  Settings is fetched the same way, once you confirm.
- **A plugin you add by its address.** When you type or scan an address under the settings' "Add
  plugin" and press Add, it fetches that URL (a plugin's `manifest.json`, or a zip and the `.zip.sha256` beside it). When you confirm,
  it fetches the zip the manifest names.
- **Updates for plugins you installed.** At most once a day (a minute after it starts, and when you
  open the settings, if the last check was over a day ago) it re-reads the manifest link of each
  plugin you added by a manifest URL, and of each of ours the link it makes from its own list on
  GitHub. When a newer version installs (by itself if it asks for no new permissions, else after
  you confirm), it fetches that version's zip. A plugin added as a plain zip is never checked.
  Where Mabel reads a PC game by its own program (Windows), a plugin of ours with such a game is
  not asked at all: its newer version comes with a new Mabel.
  The one switch in Settings → Updates, "Keep Mabel up to date", stops the daily look and every
  install by itself, of an update already found too. One thing still happens with it off: a plugin version that
  was withdrawn is put back to the one this Mabel came with, whose zip comes from GitHub.
- **Files a plugin declares as downloads, when you build its maps.** A plugin may name exact files
  it needs from the web, each pinned by its sha256 and shown among its permissions (adding or
  changing one asks again). The daemon fetches them only when a build for that game starts,
  refuses any whose hash differs, and keeps them in a `downloads` folder in its data folder (on Linux,
  `~/.local/share/mabel/downloads/`), so each is fetched once. Of Mabel's own plugins only
  Ship of Harkinian has any, two, one per game, each at the version Mabel supports:
  Ocarina of Time's source (`codeload.github.com/HarbourMasters/Shipwright/tar.gz/0dc6989…`) and
  Majora's Mask's source (`codeload.github.com/HarbourMasters/2ship2harkinian/tar.gz/99a989d…`).
  The plugin uses them to give the pins it shows their names and requirements.
- **A guide site you save.** When you save a guide's address, the daemon asks that site once
  whether it can be shown inside Mabel (its frame headers, redirects followed within the
  same public-only rule) and fetches its `/favicon.ico`. The PC fetches nothing more from it later.
  The guide itself is opened by the device you read it on, as any web page is.
- **Mabel's own updates (Windows and Linux).** From Mabel 2.7.0 they are on until you turn them off in
  Settings → Updates; before that Windows had them off, and Linux had none. An https GET of 4 small release files
  (up to 6 on Linux) on `github.com/mabelguide/mabelguide`, about once a day while the switch is on, or when you choose
  Check now or Install, then, when there is a newer one, the release itself (Windows' zip or Linux's
  `.tar.gz`); the first request is always to that address.
  On Linux it also fetches Node from nodejs.org when the release asks for another one than is installed.
  Redirects are followed only to `github.com` under `/<owner>/<repo>/releases/` (so an update
  still arrives if the repositories move to another owner), `objects.githubusercontent.com` or
  `release-assets.githubusercontent.com`; any other page, host, port or `http` is refused. Each
  file is checked against Mabel's built-in signing key before it is used, so a different
  address never makes a file trusted. The request shows GitHub your PC's
  address, the time and Node's own User-Agent.
- **The Linux install line.** The line you run in a terminal fetches its scripts and Mabel's
  release from GitHub, and Node, which Mabel runs on, from nodejs.org.
- **The developer command `mabel drive`,** which a player doesn't have: asked to run a game in
  BizHawk (`drive tas` or `drive attract` with `--emulator bizhawk`), it downloads that emulator from
  GitHub, checked against a pinned hash. It also reaches the developer's own gaming PC over `ssh`.

## What else leaves your PC

Mabel has no sign-up and no login, and no server of its own. It runs on your PC, and your phone
talks to your PC. Two things can leave, and you start both:

- **Chat,** only if you set it up, in Settings → Chat AI. It goes from each phone or tablet straight
  to the AI set up on it, with a key kept on that device; the PC relays nothing. Each question sends
  your AI where you are, what you have, your progress, who is nearby, the map's pins, what's in the
  room, the guide's lines about it, your notes from every area, and the last messages of the chat.
  Notes that look like a key are left out, but Mabel can't spot every secret: don't keep passwords
  or keys in notes.
- **A problem report,** only when you choose "Open on GitHub (sends this text to GitHub)", after you
  could read its text. Reports there are public.

## How updates are checked

- **Windows:** from Mabel 2.7.0, Mabel updates itself until you turn that off in Settings → Updates. Up to
  2.6.0 it was off at first, and a PC where it was off keeps it off. While it is on, Mabel
  looks once a day, installs only a build whose signature checks out, never while a game is being
  read (unless you press Install), and goes back to the old one if the new one doesn't start. The
  Windows installer itself is not signed yet.
- **Linux, from Mabel 2.7.0:** the same, on until you turn it off in Settings → Updates. Mabel
  itself can't write its own program: it only asks, and a small separate step outside its box fetches the
  release, checks its signature before it opens it, and swaps it in, never while a game is being read (unless
  you press Install). The old one comes back if the new one doesn't answer, or if the PC goes off half-way.
- **Linux, installed with 2.6.0 or older:** Mabel doesn't update itself yet. Run the install line once
  more, and from then on it does. An install by hand doesn't update itself: running the line over it changes that.
- **The Linux install line** installs the latest release, and still works as an update. It checks the
  release's signature before it opens the download, and then every file in it. A download you unpack by hand has a checksum beside it to check.
- **Plugins:** every plugin Mabel downloads is checked against a fingerprint before it is used. With
  Settings → Updates on, a newer version installs by itself, about a day after Mabel first saw it (at once when it came with
  a new Mabel, or at the first check after you installed the plugin yourself), when it asks for
  nothing new and none of the plugin's games is running; one that asks for more waits for your yes. On Windows, a
  plugin that reads PC games there gets its newer version with a new Mabel.

## Who can reach it

Out of the box only the PC itself can reach Mabel. Once you turn sharing on, anyone on your
network can connect, but a device sees nothing and changes nothing until you pair it on the PC.
Turn sharing off and only the PC reaches it again.

The one exception is the very first device to open Mabel on a new install or after a factory reset: it
becomes the primary device. Open Mabel on the PC first and that is the PC.
