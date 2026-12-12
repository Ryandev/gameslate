import fs from 'node:fs';
import path from 'node:path';
import { windowsAsset } from './bizhawk.js';
import type { BizhawkHost } from './bizhawk-run.js';

/* BizHawk's own install for `drive` (%LOCALAPPDATA%\GameSlate\emulators), set up for unattended runs */

/*
 * BizHawk's config for an unattended run: GDI+ display (its Direct3D and OpenGL paths failed to
 * compile shaders on one desktop), no sound, no first-boot hints. EDispMethod and
 * ESoundOutputMethod are the same in 2.1.1 and later 2.x (Config.cs). `LastWrittenFrom` is the
 * version 2.3.3+ check before loading a config: without it a modal "Mismatched version in config
 * file" box waits for a click. It starts minimized, so `RunInBackground` (keep emulating
 * without focus) is set and `StartPaused` cleared. Written before every run, so nothing a
 * person changed sticks. Rewind is off: it saves a state as the game loads, which crashed
 * BizHawk 2.3.3's Mupen64Plus (AccessViolation in SaveStateBinary from Rewinder.Initialize);
 * 2.3.3 names it RewindEnabledSmall/Medium/Large, 2.6+ Rewind.Enabled.
 */
export function unattendedConfig(version: string): Record<string, unknown> {
    return {
        LastWrittenFrom: version,
        DispMethod: 1,
        SoundOutputMethod: 3,
        SoundEnabled: false,
        FirstBoot: false,
        RunInBackground: true,
        StartPaused: false,
        RewindEnabledSmall: false,
        RewindEnabledMedium: false,
        RewindEnabledLarge: false,
        Rewind: { Enabled: false },
    };
}

/**
 * Empties every `<System>/SaveRAM` folder of this BizHawk, which only the tool uses. A movie
 * either carries its own save RAM (`StartsFromSaveRam`, MovieSaveRam.bin) or expects none, and
 * a game's earlier runs leave theirs behind (Star Fox 64 saves medals and scores).
 */
export function clearSaveRam(bizhawkDir: string): void {
    for (const system of fs.readdirSync(bizhawkDir, { withFileTypes: true })) {
        const saveRam = path.join(bizhawkDir, system.name, 'SaveRAM');
        if (system.isDirectory() && fs.existsSync(saveRam)) {
            for (const file of fs.readdirSync(saveRam))
                fs.rmSync(path.join(saveRam, file), { recursive: true });
        }
    }
}

/**
 * BizHawk for `version`, installed if it isn't, with no save RAM and an unattended config (with
 * a console's own entries on top, such as the PS1's BIOS); its folder.
 */
export function ensureBizhawk(
    host: BizhawkHost,
    version: string,
    consoleConfig?: (bizhawkDir: string) => Record<string, unknown>,
): string {
    const dir = path.join(host.gameslateDir(), 'emulators', `BizHawk-${version}`);
    if (!fs.existsSync(path.join(dir, 'EmuHawk.exe'))) {
        host.install(windowsAsset(host.release(version)).url, dir);
        if (!fs.existsSync(path.join(dir, 'EmuHawk.exe')))
            throw new Error(`BizHawk ${version}'s zip has no EmuHawk.exe`);
    }
    clearSaveRam(dir);
    const config = JSON.stringify(
        { ...unattendedConfig(version), ...consoleConfig?.(dir) },
        null,
        2,
    );
    fs.writeFileSync(path.join(dir, 'config.ini'), `${config}\n`);
    return dir;
}
