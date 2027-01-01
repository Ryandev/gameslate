import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gamesWithPictures } from '../tools/ui-check-frames.mjs';

/* Which pages the frames check opens when it is run by itself over a built site, as CI does. */
describe('the frames check, over a folder', () => {
    let site = '';
    const write = (rel: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(site, rel)), { recursive: true });
        fs.writeFileSync(path.join(site, rel), text);
    };
    beforeEach(() => {
        site = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-frames-'));
    });
    afterEach(() => {
        fs.rmSync(site, { recursive: true, force: true });
    });

    it('SITE-37: takes each game page with pictures, and no file that lies beside their folders (SITE-59)', () => {
        write('games/index.html', '<div class="gal"></div>');
        write('games/doom/index.html', '<div class="gal"></div>');
        write('games/tetris/index.html', '<p>No picture yet.</p>');
        expect(gamesWithPictures(site)).toEqual(['games/doom/']);
    });
});
