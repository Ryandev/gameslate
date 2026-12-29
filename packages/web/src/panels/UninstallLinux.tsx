import { CopyButton } from './CopyButton.js';

/* Linux, where Settings can't uninstall (SETTINGS-770): the commands that undo the one-line
 * install, from deploy/linux/install-release.sh (its SERVICE, UNIT_DIR, BIN and DATA). The page
 * shows them and runs nothing. */
export const LINUX_UNINSTALL_SAYS =
    "To uninstall GameSlate from this PC, run these commands in a terminal. They undo the one-line install; this page doesn't run them.";
export const LINUX_UNINSTALL_COMMANDS = [
    'systemctl --user disable --now gameslate.service',
    'rm -f ~/.config/systemd/user/gameslate.service ~/.local/bin/gameslate',
    'systemctl --user daemon-reload',
    'rm -rf ~/.local/share/gameslate',
].join('\n');
export const LINUX_UNINSTALL_STAYS =
    'Your notes, pins and settings (~/.config/gameslate) and cache (~/.cache/gameslate) stay: delete those folders too to remove them. The last command also removes the plugins you added, the map builds and the downloads, which are kept inside ~/.local/share/gameslate. A launch option you set in Steam stays until you remove it there.';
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
