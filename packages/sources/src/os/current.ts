import { linuxOs } from './linux/linux-os.js';
import { macosOs } from './macos/macos-os.js';
import type { Os } from './os.js';
import { windowsOs } from './windows/windows-os.js';

/** The OS for a Node platform name; throws for one the core has no folder for. */
export function osFor(platform: NodeJS.Platform): Os {
    if (platform === 'linux') return linuxOs;
    if (platform === 'win32') return windowsOs;
    if (platform === 'darwin') return macosOs;
    throw new Error(`GameSlate has no support for ${platform} (os/ holds linux, windows, macos)`);
}

let current: Os | null = null;

/** The OS this process runs on, picked once. */
export function currentOs(): Os {
    current ??= osFor(process.platform);
    return current;
}
