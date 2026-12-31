import fs from 'node:fs';
import path from 'node:path';
import { DaemonConfigFileSchema, type DaemonConfigFile } from './boundaries.js';
import { getPrimaryLanIp } from '../network/mdns.js';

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

/** Settings → Plugins' "Check for plugin updates": on unless the player turned it off
 * (PLUGINS-21). The row that changes it is PLUGINS-96. */
export const pluginUpdateChecksOn = (config: DaemonConfigFile): boolean =>
    config.checkForPluginUpdates ?? true;

/** The same, read from config.json now, so a change made while Mabel runs counts at the next ask.
 * No file: on. A file that can't be read throws (the daemon's start refuses it too). */
export function pluginUpdateChecksOnAt(configDir: string): boolean {
    const cfgPath = path.join(configDir, 'config.json');
    if (!fs.existsSync(cfgPath)) return true;
    return pluginUpdateChecksOn(
        DaemonConfigFileSchema.parse(JSON.parse(fs.readFileSync(cfgPath, 'utf8'))),
    );
}
