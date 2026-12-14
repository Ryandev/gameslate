import os from 'node:os';
import path from 'node:path';

/*
 * Where RPCS3 keeps its virtual hard drive (dev_hdd0), whose game/<TITLE_ID>/ folders hold
 * installed games and updates. RPCS3 keeps its settings in $XDG_CONFIG_HOME/rpcs3 (or
 * ~/.config/rpcs3), and vfs.yml there may move dev_hdd0 (EmuDeck puts it under
 * ~/Emulation/storage/rpcs3/). A value may start with $(EmulatorDir), itself set in vfs.yml;
 * empty, that is RPCS3's settings folder.
 */

/** RPCS3's settings folder for this user. */
export function rpcs3ConfigDir(env: NodeJS.ProcessEnv = process.env): string {
    const base = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    return path.join(base, 'rpcs3');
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
