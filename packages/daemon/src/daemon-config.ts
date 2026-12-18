import fs from 'node:fs';
import path from 'node:path';
import { DaemonConfigFileSchema, type DaemonConfigFile } from './boundaries.js';
import { getPrimaryLanIp } from './mdns.js';

export function loadOrCreateDaemonConfig(configDir: string): {
    config: DaemonConfigFile;
    ipChangedFrom: string | null;
    /** no settings were there: GameSlate's first start on this account (TRAY-07) */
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
