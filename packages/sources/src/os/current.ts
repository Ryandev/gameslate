import { linuxOs } from './linux/linux-os.js';
import type { Os } from './os.js';
import { windowsOs } from './windows/windows-os.js';

const BY_PLATFORM: ReadonlyMap<NodeJS.Platform, Os> = new Map<NodeJS.Platform, Os>([
    ['linux', linuxOs],
    ['win32', windowsOs],
]);

/** The OS for a Node platform name; throws for one GameSlate doesn't support (Linux and Windows
 * only, decided 2026-12-18: docs/plugin-architecture.md). */
export function osFor(platform: NodeJS.Platform): Os {
    const os = BY_PLATFORM.get(platform);
    if (!os) throw new Error(`GameSlate supports Linux and Windows only, not ${platform}`);
    return os;
}

let current: Os | null = null;

/** The OS this process runs on, picked once. */
export function currentOs(): Os {
    current ??= osFor(process.platform);
    return current;
}
