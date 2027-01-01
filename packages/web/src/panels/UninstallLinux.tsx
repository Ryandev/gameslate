import { CopyButton } from './CopyButton.js';

/* Linux, where Settings can't uninstall (SETTINGS-770): the commands that undo the one-line
 * install, from deploy/linux/install-release.sh (its SERVICE, UNIT_DIR, BIN and DATA). The last
 * takes Mabel's entry out of Steam first, which can be done only while Steam is closed
 * (STEAMENTRY-07): the folder holds the tool that does it, so it stays until that worked. The page shows them and runs nothing. */
export const LINUX_UNINSTALL_SAYS =
    "To uninstall Mabel from this PC, close Steam, then run these commands in a terminal. They undo the one-line install; this page doesn't run them.";
export const LINUX_UNINSTALL_COMMANDS = [
    'systemctl --user disable --now mabel-update.path mabel-update.service',
    'systemctl --user disable --now mabel.service',
    /* once more: an update that was running may have started what waits for the next one */
    'systemctl --user disable --now mabel-update.path mabel-update.service',
    'rm -f ~/.config/systemd/user/mabel.service ~/.config/systemd/user/mabel-update.service ~/.config/systemd/user/mabel-update.path ~/.local/bin/mabel',
    'sh -c \'cd ~/.local/bin && { [ -f ~/.local/share/mabel/launchers.sha256 ] && while read -r h n; do [ ! -L "$n" ] && [ -f "$n" ] && echo "$h  $n" | sha256sum -c --status && rm -f "$n"; done < ~/.local/share/mabel/launchers.sha256; for f in *-mabel *-mabel.new; do if [ -e "$f" ] || [ -L "$f" ]; then echo "left ~/.local/bin/$f"; fi; done; }\'',
    'systemctl --user daemon-reload',
    '~/.local/share/mabel/gs-steam-entry shortcut remove && rm -rf ~/.local/share/mabel',
].join('\n');
export const LINUX_UNINSTALL_STAYS =
    "Your notes, pins and settings (~/.config/mabel) and cache (~/.cache/mabel) stay: delete those folders too to remove them. The last command also removes the plugins you added, the map builds and the downloads, which are kept inside ~/.local/share/mabel. A launch option you set in Steam stays until you remove it there. A console launcher in ~/.local/bin that isn't the one the install put there stays too, and so does a copy of one ending in .new that you changed: the commands print the names of what stays.";
export function LinuxCommands() {
    return (
        <div className="settings-plate">
            <p>{LINUX_UNINSTALL_SAYS}</p>
            <pre className="uninstall-commands">
                <code>{LINUX_UNINSTALL_COMMANDS}</code>
            </pre>
            <CopyButton text={LINUX_UNINSTALL_COMMANDS} className="uninstall-commands-copy" />
            <p>{LINUX_UNINSTALL_STAYS}</p>
        </div>
    );
}
