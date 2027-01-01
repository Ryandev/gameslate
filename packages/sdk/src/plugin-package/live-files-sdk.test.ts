import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIVE_FILES_SDK } from './live-file-problems.js';
import { SDK_VERSION } from './min-sdk.js';

const sdkDir = path.resolve(import.meta.dirname, '../..');
const atLeast = (a: string, b: string): boolean => {
    const [x = 0, y = 0, z = 0] = a.split('.').map(Number);
    const [p = 0, q = 0, r = 0] = b.split('.').map(Number);
    return x !== p ? x > p : y !== q ? y > q : z >= r;
};

describe('GAMECODE-04: the sdk a plugin by game asks for is the one that opens it', () => {
    it('GAMECODE-04: the sdk that accepts live is not published before the core that opens it', () => {
        /* while the loader refuses a plugin by game (BY_GAME_NOT_HERE), no released sdk may be one a
         * plugin's minSdk can name: a core on that sdk would read it as "can open", and refuse instead */
        const refuses = fs
            .readFileSync(path.join(sdkDir, 'src/host/inspect.ts'), 'utf8')
            .includes('BY_GAME_NOT_HERE');
        expect(refuses && atLeast(SDK_VERSION, LIVE_FILES_SDK)).toBe(false);
    });

    it("GAMECODE-04: LIVE_FILES_SDK is ahead of the sdk today, and is the README's once released", () => {
        const readme = fs.readFileSync(path.join(sdkDir, 'README.md'), 'utf8');
        const released = /^- \*\*([\d.]+)\*\* \([^)]*GAMECODE-01/m.exec(readme)?.[1];
        expect(
            released === undefined
                ? atLeast(LIVE_FILES_SDK, SDK_VERSION)
                : LIVE_FILES_SDK === released,
        ).toBe(true);
    });
});
