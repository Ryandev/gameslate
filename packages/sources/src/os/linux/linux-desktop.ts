import type { OsDesktop } from '../os.js';

const set = (value: string | undefined): boolean => value !== undefined && value !== '';

/* ChimeraOS's gaming mode is a gamescope session, which has a DISPLAY of its own and no browser
 * the player could see a page in */
const GAMING_MODE = /gamescope/i;

export const linuxDesktop: OsDesktop = {
    platformName: 'linux',
    pageOpener: () => 'xdg-open',
    directAttach: true,
    waitsForFileInUse: false,
    tray: false,
    uninstallsFromPage: false,
    installFolderOf: () => {
        throw new Error('Linux has no installer to find: uninstallsFromPage is false');
    },
    findInstall: () => ({ install: { kind: 'unsupported' }, uninstaller: null }),
    pathSeparator: '/',
    hasScreen(env) {
        /* an SSH session wins over any DISPLAY: under `ssh -X` an opener would show the page on
         * the SSH client's screen, where `localhost` is another machine (PAIRING-52) */
        if (set(env.SSH_CONNECTION) || set(env.SSH_TTY)) return false;
        const session = [env.XDG_CURRENT_DESKTOP, env.XDG_SESSION_DESKTOP, env.DESKTOP_SESSION];
        if (session.some(name => name !== undefined && GAMING_MODE.test(name))) return false;
        return set(env.DISPLAY) || set(env.WAYLAND_DISPLAY);
    },
    elevated: env =>
        process.getuid?.() === 0 || set(env.SUDO_USER) || set(env.SUDO_UID) || set(env.PKEXEC_UID),
    startsAgain: (env, pid) =>
        env.MABEL_STARTS_AGAIN === 'unit' && env.SYSTEMD_EXEC_PID === String(pid),
    startsAgainWhenKilled: true,
};
