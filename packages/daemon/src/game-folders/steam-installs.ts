import { UnreadablePath, type FolderHost } from './folder-host.js';

/*
 * A Steam install wherever it is and whatever it's named, by its own files (FILES-21,
 * docs/specs/plugin-files.md): a copy or an old install under ~/Games, or a Steam on another
 * drive the registry doesn't name. Its logins sit in `config` and `userdata`, its `ssfn`
 * files at its top, and its logs, caches and app manifests name the account, so all of it is
 * refused but the games in its library (`steamapps/common/<game>`). On Linux
 * this only adds refusals: Steam's own install is found through ~/.steam.
 */

export const STEAM_LOGINS = "Steam's settings and logins";

const PROGRAMS = ['steam.exe', 'steamcmd.exe', 'steam.sh'];
const LOGIN_FILES = ['loginusers.vdf', 'config.vdf'];

/* Whether `dir` holds `config/loginusers.vdf` or `config/config.vdf`, or Steam's program beside
 * a `config` folder, names in any letter case. Throws an UnreadablePath when it can't tell. */
function isSteamInstall(dir: string, host: FolderHost): boolean {
    const names = host.list(dir);
    if (names === null) return false;
    const lower = names.map(n => n.toLowerCase());
    const hasProgram = lower.some(n => PROGRAMS.includes(n));
    return names
        .filter(n => n.toLowerCase() === 'config')
        .some(config => {
            /* A `config` that can't be listed is judged a Steam install's: the stricter verdict,
             * since only its games stay readable. GameSlate's own service makes Steam's config
             * inaccessible on Linux (deploy/gameslate.service), which refused every Steam game
             * folder (FILES-23). */
            let inConfig: string[] | null;
            try {
                inConfig = host.list(host.join(dir, config));
            } catch (e) {
                if (e instanceof UnreadablePath) return true;
                throw e;
            }
            if (inConfig === null) return false;
            return hasProgram || inConfig.some(n => LOGIN_FILES.includes(n.toLowerCase()));
        });
}

/**
 * Why the resolved folder `real` is a Steam install found by its files, or in one and not in a
 * game of its library, or null: it and every folder above it, up to the home folder (`home`, resolved) or
 * the drive's root, are checked (FILES-21). A game in the install's `steamapps/common`, and what's
 * inside it, stays readable. Throws an UnreadablePath when a folder can't be listed, so a check
 * that can't be made refuses the folder.
 */
export function steamInstallProblem(real: string, home: string, host: FolderHost): string | null {
    const stop = host.ruleForm(home);
    for (let dir = real; ;) {
        if (isSteamInstall(dir, host)) {
            const below = real
                .slice(dir.length)
                .split(/[\\/]/)
                .filter(p => p !== '')
                .map(p => p.toLowerCase());
            const [first, second, game] = below;
            if (first === undefined) return `it holds ${STEAM_LOGINS}`;
            /* only its games: its logs, caches and app manifests name the account too */
            const inGame = first === 'steamapps' && second === 'common' && game !== undefined;
            if (!inGame) return `that's ${STEAM_LOGINS}`;
        }
        const parent = host.parentOf(dir);
        if (host.ruleForm(dir) === stop || parent === dir) return null;
        dir = parent;
    }
}
