# Installing Mabel on Linux by hand

These are the manual steps for a Linux PC (x86-64), moved here from the README when it was
rewritten for players (#313). The one-line install does all of this for you: in a terminal on the
PC, run
`curl -fsSL https://raw.githubusercontent.com/mabelguide/mabelguide/v2.7.0/deploy/linux/install.sh | sh`
(it installs the latest release, and checks it before it runs anything:
`docs/specs/linux-install.md`). From Mabel 2.7.0 such an install keeps itself and its plugins up to
date; one of 2.6.0 or older needs the line run once more first. Settings → Updates turns that off. To have it off
from the start, end the line with `| sh -s -- --no-updates` in place of `| sh`. That also turns it off when it was
on before, and Settings → Updates turns it on again.

These steps are for doing it by hand, and an install by hand doesn't update Mabel itself: do them again for a
newer release, or run the line, which goes in over it. Its plugins do update: for those to start off too, make an
empty file, `~/.local/share/mabel/updates-start-off`, before the first start. The phone must be on the same network.

1. Download `mabel-<version>.tar.gz` from the
   [releases](https://github.com/mabelguide/mabelguide/releases), check it against the `.sha256`
   beside it, and unpack it into `~/.local/share/mabel` (the archive holds a
   `mabel-<version>/` folder, which `--strip-components=1` drops):
   `mkdir -p ~/.local/share/mabel && tar xzf mabel-<version>.tar.gz --strip-components=1 -C ~/.local/share/mabel`.
   Make the folders the service writes to as well, because the service (`mabel.service`) won't start without them and says it could not set up its file system (the daemon you start by hand in step 4 does not need them):
   `mkdir -p ~/.local/share/mabel/installed ~/.local/share/mabel/local-assets ~/.local/share/mabel/downloads`.
   The plugins Mabel adds at its first start are named in `~/.local/share/mabel/plugins-wanted.json`,
   for example `{"installId": "by-hand-1", "ids": ["some-game", "another-game"]}` (`"ids": []` for none); with no
   file, no plugin is added, and you can add them later in Settings, Plugins. Change the `installId` to have a changed list read again.
2. Unpack Node.js 24 or newer ([nodejs.org](https://nodejs.org/en/download), the Linux x64
   binary) into `~/.local/share/mabel/node`, so that `~/.local/share/mabel/node/bin/node`
   exists. Mabel brings its own Node because gaming distributions often have none.
3. Copy `bin/mabel` and the console launch wrappers (`bin/n64-mabel`, `bin/ps1-mabel`,
   `bin/ngc-mabel`, `bin/dreamcast-mabel`, `bin/ps3-mabel`,
   `bin/xbox360-mabel`) into `~/.local/bin`.
4. Start it: `~/.local/bin/mabel daemon`. At first it answers only this PC
   (`http://localhost:4310/`): to open it on your phone, run `~/.local/bin/mabel connect` (it opens that page with a
   code to scan), or turn on "Let other devices on this network connect" in its Settings → Share
   with another device, in a browser on this PC.
   `~/.local/bin/mabel status` then prints the link to open on your phone (`http://mabel-<pc>.local:4310/`),
   Mabel's certificate's fingerprint (to compare, if you like, with the one your phone
   installs) and the devices you've paired. The gaming PC (ChimeraOS), whose own browser is
   on the TV, sets `MABEL_NETWORK_ACCESS=always` (the lines of `mabel.service` between its `# gaming-pc-only` markers), so
   phones can always connect. A phone opens the link once, and its browser warns that the
   connection isn't private: that is expected, because Mabel makes its own certificate for your
   home network. Follow the page's steps (install Mabel's certificate, or on Android and a
   computer choose Advanced, then Proceed), and the phone then uses Mabel over https. Once other devices can connect (the switch on, or the service's
   `always`), a device sees nothing of Mabel until you add it from
   Mabel on this PC (Settings → Share with another device → Add a device, or
   `~/.local/bin/mabel pairing` in a terminal on the PC); only an added device can open it, change pins and notes,
   or install plugins and build maps. The one exception is the very first device to open Mabel on a new install or after a factory reset: it becomes the primary device. Open Mabel on the PC first and that is the PC. Your AI key stays in your phone's browser and is never
   sent to the PC. Pages from other websites can't change anything. The daemon answers only to the PC's own names (`<pc>`, `<pc>.local`) and
   addresses; list any other name you reach it by in `MABEL_ALLOWED_HOSTS` (comma separated).
   To start it at login, copy `mabel.service` into `~/.config/systemd/user/`. On a desktop,
   first delete the lines from `# gaming-pc-only: begin` to `# gaming-pc-only: end`, which keep the
   network switch on (the one-step install does this for you). Then run
   `systemctl --user enable --now mabel`.
5. Launch games through Mabel: it reads the memory only of games started through its
   launch wrapper, and adding the wrapper to a game is your consent to read that game (a plugin
   can never reach another program, such as your browser). In Steam, set the game's launch
   options to `~/.local/bin/mabel run -- %command%`. For a game that isn't in Steam, open a terminal and
   type `~/.local/bin/mabel run --`, then the game's own command. For console games on ChimeraOS,
   `n64-mabel`, `ps1-mabel`, `ngc-mabel` and `dreamcast-mabel` do the same for
   the system's N64, PS1, GameCube and Dreamcast launchers, and `ps3-mabel <game folder>`
   runs RPCS3's AppImage (`~/Applications/rpcs3.AppImage`) on a PS3 game, and
   `xbox360-mabel <disc image>` runs EmuDeck's Xenia (under Proton) on an Xbox 360 game. Each is one
   command with the game after it, such as `~/.local/bin/ps3-mabel <game folder>`, and needs the
   program it starts to be there. A game Mabel knows
   but you started another way isn't read: the app says "Launch <game> through Mabel to read it",
   with that launch option.
6. The release holds no plugins: Mabel downloads the ones named in `plugins-wanted.json` (step 1) the
   first time it starts, so a hand install that made no such file has none, and no game is supported
   until you add them. There are two ways to add them:
   - Make `plugins-wanted.json` as step 1 says (or change its `installId`, if it is there already)
     and start Mabel again.
   - Or open the settings (the cog) on your phone, paste the plugin's manifest URL under
     "Add plugin" (for a GitHub release,
     `https://github.com/<owner>/<repo>/releases/latest/download/manifest.json`), check the games and
     permissions it shows, and confirm.

   Plugins live in `~/.local/share/mabel/installed/`.
7. To uninstall (the one-line install, or these steps), close Steam, then run in a terminal on the PC:
   ```
   systemctl --user disable --now mabel-update.path mabel-update.service
   systemctl --user disable --now mabel.service
   systemctl --user disable --now mabel-update.path mabel-update.service
   rm -f ~/.config/systemd/user/mabel.service ~/.config/systemd/user/mabel-update.service ~/.config/systemd/user/mabel-update.path ~/.local/bin/mabel
   sh -c 'cd ~/.local/bin && { [ -f ~/.local/share/mabel/launchers.sha256 ] && while read -r h n; do [ ! -L "$n" ] && [ -f "$n" ] && echo "$h  $n" | sha256sum -c --status && rm -f "$n"; done < ~/.local/share/mabel/launchers.sha256; for f in *-mabel *-mabel.new; do if [ -e "$f" ] || [ -L "$f" ]; then echo "left ~/.local/bin/$f"; fi; done; }'
   systemctl --user daemon-reload
   ~/.local/share/mabel/gs-steam-entry shortcut remove && rm -rf ~/.local/share/mabel
   ```
   The first three stop Mabel and what updates it, and take both out of your login (the same line twice,
   in case an update was running; Mabel 2.6.0 and older have no updater, so there systemctl answers that
   `mabel-update` doesn't exist, which is fine); the next removes the units and the
   `mabel` command; the one after removes the console launchers (`n64-mabel` and the like) the
   one-line install put in `~/.local/bin`, each only if it is still the file the install recorded
   (one you changed, copied there by hand, or that is now a link stays, and so does a `<name>.new`
   you changed; the line prints the name of everything of that kind still there, so with a hand
   install, which has no record, it removes none and names them all: delete those yourself); the last takes Mabel out of Steam, if you
   added it there (Steam has to be closed, or it says so and stops), then removes the program folder, which also holds the
   plugins you added (`installed`), map builds (`local-assets`) and `downloads`. Your notes, pins
   and settings (`~/.config/mabel`) and cache (`~/.cache/mabel`) stay: delete them too to
   remove everything. A launch option you set in Steam stays until you remove it there. Settings →
   Danger zone → Uninstall Mabel shows the same commands on Linux, with a Copy button, and runs
   nothing.
