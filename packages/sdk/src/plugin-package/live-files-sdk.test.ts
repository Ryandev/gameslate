import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIVE_FILES_SDK } from './manifest.js';
import { SDK_VERSION } from './min-sdk.js';

describe('GAMECODE-04: the sdk a plugin by game asks for is the one that opens it', () => {
    it('LIVE_FILES_SDK names the version the live-files change ships in', () => {
        const sdk = path.resolve(import.meta.dirname, '../..');
        const [major, minor] = SDK_VERSION.split('.').map(Number);
        const readme = fs.readFileSync(path.join(sdk, 'README.md'), 'utf8');
        /* written ahead of the release, and read off the README once the lead has moved the bullet */
        const shipsIn = fs.existsSync(path.join(sdk, 'changes/plugin-live-files.md'))
            ? `${major}.${(minor ?? 0) + 1}.0`
            : /^- \*\*([\d.]+)\*\* \([^)]*GAMECODE-01/m.exec(readme)?.[1];
        expect(LIVE_FILES_SDK).toBe(shipsIn);
    });
});
