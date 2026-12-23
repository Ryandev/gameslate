import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bizhawkZipSha256, windowsAsset } from './bizhawk.js';
import type { BizhawkHost } from './bizhawk-run.js';
import { guard } from '@gameslate/sdk';

/* BizHawk's own install for `drive` (%LOCALAPPDATA%\GameSlate\emulators), set up for unattended runs */

/*
 * BizHawk's config for an unattended run: GDI+ display (its Direct3D and OpenGL paths failed to
 * compile shaders on one desktop), no sound, no first-boot hints. EDispMethod and
 * ESoundOutputMethod are the same in 2.1.1 and later 2.x (Config.cs). `LastWrittenFrom` is the
 * version 2.3.3+ check before loading a config: without it a modal "Mismatched version in config
 * file" box waits for a click. It never has the focus, so `RunInBackground` (keep emulating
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
 * Downloads a zip (`io.download` writes `url` to a file), checks it against `sha256` and only then
 * unpacks it into `dir`; a mismatch deletes the download and throws, with nothing unpacked.
 */
export function installPinnedZip(
    url: string,
    dir: string,
    sha256: string,
    io: {
        download: (url: string, file: string) => void;
        unpack: (zip: string, dir: string) => void;
    },
): void {
    const zip = `${dir}.zip`;
    io.download(url, zip);
    try {
        const actual = createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
        guard(
            actual === sha256,
            `${url} has sha256 ${actual}, not the pinned ${sha256}: not installed`,
        );
        fs.mkdirSync(dir, { recursive: true });
        io.unpack(zip, dir);
    } finally {
        fs.rmSync(zip, { force: true });
    }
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
    /* a remote host's BizHawk is installed there by hand, and checked as the run starts
     * (common/pc-host.ts); its config is written here and copied over with the run */
    if (host.remote) fs.mkdirSync(dir, { recursive: true });
    else if (!fs.existsSync(path.join(dir, 'EmuHawk.exe'))) {
        /* before anything is fetched: a version with no pin is refused, not downloaded */
        const sha256 = bizhawkZipSha256(version);
        host.install(windowsAsset(host.release(version)).url, dir, sha256);
        guard(
            fs.existsSync(path.join(dir, 'EmuHawk.exe')),
            `BizHawk ${version}'s zip has no EmuHawk.exe`,
        );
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
