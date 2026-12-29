import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STEAM_LAUNCH_LINE } from '../packages/web/src/banners/NoGameSteps.js';

/* SHELL-71: the line the no-game page shows is the one the daemon's notice gives and the manual says */
describe('the Steam launch option', () => {
    it('SHELL-71: the page shows the daemon’s STEAM_LAUNCH_OPTION and the manual’s line', () => {
        const daemon = readFileSync('packages/daemon/src/attach/direct-attach.ts', 'utf8');
        expect(daemon).toContain(`STEAM_LAUNCH_OPTION = '${STEAM_LAUNCH_LINE}'`);
        const manual = readFileSync('docs/install-linux-manual.md', 'utf8');
        expect(manual).toContain(`\`${STEAM_LAUNCH_LINE}\``);
    });
});
