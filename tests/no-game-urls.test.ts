import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DISCORD_URL, GAMES_LIST_URL } from '../packages/web/src/settings/appConfig.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

describe('the addresses the no-game page opens', () => {
    it("SHELL-79: the Discord invite is the site's own, read from tools/site/shell.mjs", () => {
        const own = /export const DISCORD_URL = '([^']+)';/.exec(read('tools/site/shell.mjs'));
        expect(own?.[1]).toBeDefined();
        expect(DISCORD_URL).toBe(own?.[1]);
    });

    it("SHELL-79: the games list is the site's front page at the section its page names `games`", () => {
        expect(GAMES_LIST_URL).toBe('https://mabelguide.github.io/mabelguide/#games');
        /* the site is at that address (docs/development.md) and its list is the section with this id */
        expect(read('docs/development.md')).toContain('(https://mabelguide.github.io/mabelguide/)');
        expect(read('tools/site/page.mjs')).toContain('id="games"');
    });
});
