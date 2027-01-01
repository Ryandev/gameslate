import fs from 'node:fs';
import path from 'node:path';
import { DaemonConfigFileSchema, type DaemonConfigFile } from './boundaries.js';
import { getPrimaryLanIp } from '../network/mdns.js';
import { replaceFile } from './replace-file.js';
import { updatesStartOn } from './updates-start.js';

export function loadOrCreateDaemonConfig(configDir: string): {
    config: DaemonConfigFile;
    ipChangedFrom: string | null;
    /** no settings were there: Mabel's first start on this account (TRAY-07) */
    firstRun: boolean;
} {
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    const cfgPath = path.join(configDir, 'config.json');
    const firstRun = !fs.existsSync(cfgPath);
    const cfg: DaemonConfigFile = !firstRun
        ? DaemonConfigFileSchema.parse(JSON.parse(fs.readFileSync(cfgPath, 'utf8')))
        : {};
    const currentIp = getPrimaryLanIp();
    let ipChangedFrom: string | null = null;
    if (currentIp && cfg.lastKnownIp && cfg.lastKnownIp !== currentIp) {
        ipChangedFrom = cfg.lastKnownIp;
    }
    if (currentIp) {
        cfg.lastKnownIp = currentIp;
    }
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
    return { config: cfg, ipChangedFrom, firstRun };
}

/** Saves the network switch in config.json beside the rest (NETWORK-05). Throws when it can't:
 * the switch then stays as it was. */
export function saveLanAccess(configDir: string, lan: boolean): void {
    const cfgPath = path.join(configDir, 'config.json');
    const cfg: DaemonConfigFile = fs.existsSync(cfgPath)
        ? DaemonConfigFileSchema.parse(JSON.parse(fs.readFileSync(cfgPath, 'utf8')))
        : {};
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg, lanAccess: lan }, null, 2) + '\n', {
        mode: 0o600,
    });
}

/** Where the plugins' switch is saved, and what it is until it has been (updates-start.ts). */
export interface PluginUpdateSwitch {
    configDir: string;
    updatesStartOffFile: string;
}

/** Whether plugins are checked for updates (PLUGINS-100): what the player saved, else on, unless the
 * install said updates start off (LINUXINSTALL-73). Read now, so a change made while Mabel runs counts
 * at the next ask. A settings file that can't be read throws (the daemon's start refuses it too). */
export function pluginUpdateChecksOnAt(from: PluginUpdateSwitch): boolean {
    const cfgPath = path.join(from.configDir, 'config.json');
    const config: DaemonConfigFile = fs.existsSync(cfgPath)
        ? DaemonConfigFileSchema.parse(JSON.parse(fs.readFileSync(cfgPath, 'utf8')))
        : {};
    return config.checkForPluginUpdates ?? updatesStartOn(from.updatesStartOffFile);
}

/** The switch as saved, or undefined when nothing was ever saved: "nothing saved" is a different
 * answer from "on" (the one Updates switch falls back to the updater's saved answer then). */
export function savedPluginUpdateChecksAt(configDir: string): boolean | undefined {
    const cfgPath = path.join(configDir, 'config.json');
    if (!fs.existsSync(cfgPath)) return undefined;
    return DaemonConfigFileSchema.parse(JSON.parse(fs.readFileSync(cfgPath, 'utf8')))
        .checkForPluginUpdates;
}

/** What Mabel's own switch is while nobody has saved it: off where the plugins' was turned off, as on an
 * install that had no updater of its own yet, or where the install said so (LINUXINSTALL-73, UPDATES-08). */
export function mabelUpdatesStartOn(from: PluginUpdateSwitch): boolean {
    try {
        if (savedPluginUpdateChecksAt(from.configDir) === false) return false;
    } catch (e) {
        /* Reported: whether they were turned off isn't known, which never turns updates on */
        console.error("[updates] the plugins' update switch can't be read:", e);
        return false;
    }
    return updatesStartOn(from.updatesStartOffFile);
}

/** Saves the plugins' switch in config.json beside the rest, on as well as off: a saved answer
 * always wins over what a fresh install would choose. Throws when it can't. */
export function savePluginUpdateChecks(configDir: string, on: boolean): void {
    const cfgPath = path.join(configDir, 'config.json');
    const cfg: DaemonConfigFile = fs.existsSync(cfgPath)
        ? DaemonConfigFileSchema.parse(JSON.parse(fs.readFileSync(cfgPath, 'utf8')))
        : {};
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    /* written beside and moved over, so a power cut leaves the old file or the new one whole */
    const temp = `${cfgPath}.new`;
    fs.writeFileSync(temp, JSON.stringify({ ...cfg, checkForPluginUpdates: on }, null, 2) + '\n', {
        mode: 0o600,
    });
    replaceFile(temp, cfgPath);
}
