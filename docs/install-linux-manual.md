# Installing GameSlate on Linux by hand

These are the manual steps for a Linux PC (x86-64), moved here from the README when it was
rewritten for players (#313). The one-line install (`docs/specs/linux-install.md`, offered on the
project's site) does all of this for you; these steps are for doing it by hand. The phone must be
on the same network.

1. Download `gameslate-<version>.tar.gz` from the
   [releases](https://github.com/Ryandev/gameslate/releases), check it against the `.sha256`
   beside it, and unpack it into `~/.local/share/gameslate` (the archive holds a
   `gameslate-<version>/` folder, which `--strip-components=1` drops):
   `mkdir -p ~/.local/share/gameslate && tar xzf gameslate-<version>.tar.gz --strip-components=1 -C ~/.local/share/gameslate`.
   Make the folders the service writes to as well, because the service (`gameslate.service`) won't start without them and says it could not set up its file system (the daemon you start by hand in step 4 does not need them):
   `mkdir -p ~/.local/share/gameslate/installed ~/.local/share/gameslate/local-assets ~/.local/share/gameslate/downloads`.
   The plugins GameSlate adds at its first start are named in `~/.local/share/gameslate/plugins-wanted.json`,
   for example `{"installId": "by-hand-1", "ids": ["some-game", "another-game"]}` (`"ids": []` for none); with no
   file, no plugin is added, and you can add them later in Settings, Plugins. Change the `installId` to have a changed list read again.
2. Unpack Node.js 22 or newer ([nodejs.org](https://nodejs.org/en/download), the Linux x64
   binary) into `~/.local/share/gameslate/node`, so that `~/.local/share/gameslate/node/bin/node`
   exists. GameSlate brings its own Node because gaming distributions often have none.
3. Copy `bin/gameslate` and the console launch wrappers (`bin/n64-gameslate`, `bin/ps1-gameslate`,
   `bin/ngc-gameslate`, `bin/dreamcast-gameslate`, `bin/ps3-gameslate`,
   `bin/xbox360-gameslate`) into `~/.local/bin`.
4. Start it: `~/.local/bin/gameslate daemon`. At first it answers only this PC
   (`http://localhost:4310/`): to open it on your phone, run `gameslate connect` (it opens that page with a
   code to scan), or turn on "Let other devices on this network connect" in its Settings → Share
   with another device, in a browser on this PC.
   `gameslate status` then prints the link to open on your phone (`http://gameslate-<pc>.local:4310/`),
   GameSlate's certificate's fingerprint (to compare, if you like, with the one your phone
   installs) and the devices you've paired. The gaming PC (ChimeraOS), whose own browser is
   on the TV, sets `GAMESLATE_NETWORK_ACCESS=always` (the lines of `gameslate.service` between its `# gaming-pc-only` markers), so
   phones can always connect. A phone opens the link once, and its browser warns that the
   connection isn't private: that is expected, because GameSlate makes its own certificate for your
   home network. Follow the page's steps (install GameSlate's certificate, or on Android and a
   computer choose Advanced, then Proceed), and the phone then uses GameSlate over https. Once other devices can connect (the switch on, or the service's
   `always`), a device sees nothing of GameSlate until you add it from
   GameSlate on this PC (Settings → Share with another device → Add a device, or `gameslate
   pairing` in a terminal on the PC); only an added device can open it, change pins and notes,
   or install plugins and build maps. The one exception is the very first device to open GameSlate on a new install or after a factory reset: it becomes the primary device. Open GameSlate on the PC first and that is the PC. Your AI key stays in your phone's browser and is never
   sent to the PC. Pages from other websites can't change anything. The daemon answers only to the PC's own names (`<pc>`, `<pc>.local`) and
   addresses; list any other name you reach it by in `GAMESLATE_ALLOWED_HOSTS` (comma separated).
   To start it at login, copy `gameslate.service` into `~/.config/systemd/user/`. On a desktop,
   first delete the lines from `# gaming-pc-only: begin` to `# gaming-pc-only: end`, which keep the
   network switch on (the one-step install does this for you). Then run
   `systemctl --user enable --now gameslate`.
5. Launch games through GameSlate: it reads the memory only of games started through its
   launch wrapper, and adding the wrapper to a game is your consent to read that game (a plugin
   can never reach another program, such as your browser). In Steam, set the game's launch
   options to `~/.local/bin/gameslate run -- %command%`. For console games on ChimeraOS,
   `n64-gameslate`, `ps1-gameslate`, `ngc-gameslate` and `dreamcast-gameslate` do the same for
   the system's N64, PS1, GameCube and Dreamcast launchers, and `ps3-gameslate <game folder>`
   runs RPCS3's AppImage (`~/Applications/rpcs3.AppImage`) on a PS3 game, and
   `xbox360-gameslate <disc image>` runs EmuDeck's Xenia (under Proton) on an Xbox 360 game. A game GameSlate knows
   but you started another way isn't read: the app says "Launch <game> through GameSlate to read it",
   with that launch option.
6. The release has the plugins listed in the README's Supported games section built in. To add another, open the settings (the
   cog) on your phone, paste the plugin's manifest URL under "Add plugin" (for a GitHub release,
   `https://github.com/<owner>/<repo>/releases/latest/download/manifest.json`), check the games and
   permissions it shows, and confirm. Added plugins live in `~/.local/share/gameslate/installed/`.
7. To uninstall (the one-line install, or these steps), close Steam, then run in a terminal on the PC:
   ```
   systemctl --user disable --now gameslate.service
   rm -f ~/.config/systemd/user/gameslate.service ~/.local/bin/gameslate
   (cd ~/.local/bin && while read -r h n; do [ -e "$n" ] || continue; echo "$h  $n" | sha256sum -c --status && rm "$n" || echo "left ~/.local/bin/$n"; done) < ~/.local/share/gameslate/launchers.sha256
   systemctl --user daemon-reload
   ~/.local/share/gameslate/gs-steam-entry shortcut remove && rm -rf ~/.local/share/gameslate
   ```
   The first stops the service and takes it out of your login; the second removes the unit and the
   `gameslate` command; the third removes the console launchers (`n64-gameslate` and the like) the
   one-line install put in `~/.local/bin`, each only if it is still the file the install recorded
   (one you changed, or copied there by hand, stays and its name is printed, as does any
   `<name>.new` the install left beside it: delete those yourself; with a hand install there is
   no record, so it prints an error and removes none); the last takes GameSlate out of Steam, if you
   added it there (Steam has to be closed, or it says so and stops), then removes the program folder, which also holds the
   plugins you added (`installed`), map builds (`local-assets`) and `downloads`. Your notes, pins
   and settings (`~/.config/gameslate`) and cache (`~/.cache/gameslate`) stay: delete them too to
   remove everything. A launch option you set in Steam stays until you remove it there. Settings →
   Danger zone → Uninstall GameSlate shows the same commands on Linux, with a Copy button, and runs
   nothing.
