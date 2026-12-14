import path from 'node:path';

/*
 * Where RPCS3 keeps its virtual hard drive (dev_hdd0), whose game/<TITLE_ID>/ folders hold
 * installed games and updates. RPCS3 keeps its settings in $XDG_CONFIG_HOME/rpcs3 (or
 * ~/.config/rpcs3) of its own environment: a headless run's (ps3-gameslate under
 * GAMESLATE_HEADLESS) is its profile's, not the player's. vfs.yml there may move dev_hdd0 (EmuDeck puts it under
 * ~/Emulation/storage/rpcs3/). A value may start with $(EmulatorDir), itself set in vfs.yml;
 * empty, that is RPCS3's settings folder.
 */

/**
 * RPCS3's settings folder for a process with environment `env`, as RPCS3 finds it on Linux
 * (fs::get_config_dir): $XDG_CONFIG_HOME/rpcs3 when it's set (even empty), else
 * $HOME/.config/rpcs3. Throws with neither: RPCS3 would use ./config under its working folder.
 * (A portable RPCS3, with a portable/ folder beside its executable, isn't followed.)
 */
export function rpcs3ConfigDir(env: Readonly<Record<string, string | undefined>>): string {
    const xdg = env.XDG_CONFIG_HOME;
    if (xdg !== undefined) return path.normalize(`${xdg}/rpcs3`);
    if (env.HOME !== undefined) return path.normalize(`${env.HOME}/.config/rpcs3`);
    throw new Error(
        `RPCS3 runs with neither XDG_CONFIG_HOME nor HOME, so its settings folder isn't known`,
    );
}

/** A process's environment from /proc/<pid>/environ's text: NUL-separated `NAME=value`s. A name
 * given twice is its first value, as getenv finds it. */
export function parseEnviron(text: string): Record<string, string> {
    const env: Record<string, string> = {};
    for (const entry of text.split('\0')) {
        const eq = entry.indexOf('=');
        const name = entry.slice(0, eq);
        if (eq > 0 && !(name in env)) env[name] = entry.slice(eq + 1);
    }
    return env;
}

const EMULATOR_DIR = '$(EmulatorDir)';

/* a vfs.yml value: the text after `<key>:`, unquoted */
function vfsValue(vfsText: string, key: string): string | null {
    for (const line of vfsText.split(/\r?\n/)) {
        if (!line.startsWith(`${key}:`)) continue;
        const value = line.slice(key.length + 1).trim();
        return value.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
    }
    return null;
}

/** dev_hdd0 as RPCS3 resolves it, from its settings folder and that folder's vfs.yml (null
 * when there's none: RPCS3's default). */
export function rpcs3Hdd0(configDir: string, vfsText: string | null): string {
    const emulatorDir = (vfsText && vfsValue(vfsText, EMULATOR_DIR)) || `${configDir}/`;
    const hdd0 = vfsText ? vfsValue(vfsText, '/dev_hdd0/') : null;
    if (!hdd0) return path.join(configDir, 'dev_hdd0');
    return path.resolve(hdd0.split(EMULATOR_DIR).join(emulatorDir));
}
