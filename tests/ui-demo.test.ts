import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { notReady, runAt, unknownGames } from '../tools/ui-demo.mjs';

let root = '';
let plugins = '';
const addPlugin = (id: string, games: string[]) => {
    fs.mkdirSync(path.join(plugins, id));
    fs.writeFileSync(
        path.join(plugins, id, 'manifest.json'),
        JSON.stringify({ id, games: games.map(game => ({ id: game })) }),
    );
};
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ui-demo-'));
    plugins = path.join(root, 'dist/plugins');
    fs.mkdirSync(plugins, { recursive: true });
    addPlugin('two-games', ['second', 'first']);
    addPlugin('one-game', ['third']);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('DEMO-83: a demo over some games names games there are', () => {
    it('DEMO-83: goes on for listed games, of any plugin, and for a demo over them all', () => {
        expect(unknownGames('first,third', plugins)).toBeUndefined();
        expect(unknownGames(undefined, plugins)).toBeUndefined();
    });

    it('DEMO-83: refuses one that no plugin lists, and names the ids there are', () => {
        expect(unknownGames('first,oot', plugins)).toBe(
            'MABEL_DEMO_GAMES names "oot", which no built plugin lists. The games there are: first, second, third',
        );
    });

    it('DEMO-83: refuses an empty name, which runs over no game', () => {
        expect(unknownGames('', plugins)).toContain('names "", which');
    });

    it('DEMO-83: the demo asks it before anything waits or runs', async () => {
        fs.mkdirSync(path.join(root, 'packages/web/dist'), { recursive: true });
        for (const file of ['dist/mabel-demo.mjs', 'packages/web/dist/index.html'])
            fs.writeFileSync(path.join(root, file), '');
        fs.writeFileSync(path.join(root, 'plugins.lock.json'), JSON.stringify({ plugins: [] }));
        const ran: string[] = [];
        const demoOver = (games: string) =>
            runAt(
                { where: 'here', localPlugins: [] },
                {
                    notBuilt: notReady(root, { MABEL_DEMO_GAMES: games }),
                    gate: () => Promise.resolve(void ran.push('gate')),
                    here: () => {
                        ran.push('demo');
                        return { passed: true };
                    },
                    remote: () => Promise.reject(new Error('sent to the PC')),
                    log: () => undefined,
                },
            );
        const refused = await demoOver('oot');
        expect(refused).toMatchObject({ passed: false });
        expect(JSON.stringify(refused)).toContain('no built plugin lists');
        expect(ran).toEqual([]);
        expect(await demoOver('first')).toEqual({ passed: true });
        expect(ran).toEqual(['gate', 'demo']);
    });
});
