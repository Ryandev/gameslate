import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { unknownGames } from '../tools/ui-demo.mjs';

let plugins = '';
const addPlugin = (id: string, games: string[]) => {
    fs.mkdirSync(path.join(plugins, id));
    fs.writeFileSync(
        path.join(plugins, id, 'manifest.json'),
        JSON.stringify({ id, games: games.map(game => ({ id: game })) }),
    );
};
beforeEach(() => {
    plugins = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ui-demo-'));
    addPlugin('two-games', ['second', 'first']);
    addPlugin('one-game', ['third']);
});
afterEach(() => fs.rmSync(plugins, { recursive: true, force: true }));

describe('DEMO-82: a demo over some games names games there are', () => {
    it('DEMO-82: goes on for listed games, of any plugin, and for a demo over them all', () => {
        expect(unknownGames('first,third', plugins)).toBeUndefined();
        expect(unknownGames(undefined, plugins)).toBeUndefined();
    });

    it('DEMO-82: refuses one that no plugin lists, and names the ids there are', () => {
        expect(unknownGames('first,oot', plugins)).toBe(
            'MABEL_DEMO_GAMES names "oot", which no built plugin lists. The games there are: first, second, third',
        );
    });

    it('DEMO-82: refuses an empty name, which runs over no game', () => {
        expect(unknownGames('', plugins)).toContain('names "", which');
    });
});
