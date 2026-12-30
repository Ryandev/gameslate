import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    demoPluginList,
    leaks,
    orderedOpening,
    routePaths,
    writeSnapshot,
} from '../tools/demo-snapshot.mjs';

const PC = 'example-pc.local';
const USER = 'user';
const who = { hostnames: [PC], userNames: [USER], homeDirs: [`/Users/${USER}`] };

describe('the demo snapshot tool', () => {
    it('DEMO-18: a recording that names this computer is refused', () => {
        expect(leaks(`{"hostname":"${PC.toUpperCase()}"}`, [PC], [])).toEqual([PC]);
    });

    it('DEMO-18: a user name is refused as a path segment, and every kind of absolute folder is', () => {
        expect(leaks(`{"p":"/x/${USER}/games"}`, [], [], [USER])).toEqual([USER]);
        expect(leaks('{"p":"C:\\\\x\\\\user\\\\g"}', [], [], [USER])).toEqual([USER]);
        for (const p of [
            '/Users/user/g',
            '/home/user/work',
            '/private/var/x',
            '/var/folders/ab/c',
            '/opt/game',
            '/srv/data',
            '/mnt/disk',
            '/tmp/gs-1/a',
            'C:\\\\Users\\\\user',
        ]) {
            expect(leaks(`{"p":"${p}"}`, [], []), p).toEqual(['a path of the build machine']);
        }
        expect(leaks('"/tmp/gs-1/a"', [], ['/tmp/gs-1'])).toContain('/tmp/gs-1');
    });

    it('DEMO-18: a short user name inside another word, or in a credit, is not a leak', () => {
        expect(leaks('3 stats, 4 plats', ['ats'], [], ['ats'])).toEqual([]);
        expect(leaks('Perfect Dark decompilation (Ryan Dwyer)', [], [], ['ryan'])).toEqual([]);
        expect(leaks('{"path":"/api/packs/doom","u":"/local-assets/doom/a.svg"}', [], [])).toEqual(
            [],
        );
    });

    it('DEMO-18: the recording is not written when it names this computer, and is when it does not', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-snap-'));
        try {
            const out = path.join(dir, 'sub', 'demo-data.json');
            expect(() => writeSnapshot({ a: `at /home/${USER}/x` }, out, who)).toThrow(
                /names this computer/,
            );
            expect(fs.existsSync(out)).toBe(false);
            expect(() => writeSnapshot({ a: PC }, out, who)).toThrow(/names this computer/);
            expect(fs.existsSync(path.dirname(out))).toBe(false);
            writeSnapshot({ a: 'fine' }, out, who);
            expect(JSON.parse(fs.readFileSync(out, 'utf8'))).toEqual({ a: 'fine' });
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it("DEMO-03: the snapshot lists the game's pack, plugins, registry and local assets", () => {
        expect(routePaths('doom', ['manifest.json', 'maps/a.svg'])).toEqual([
            '/api/packs/doom',
            '/api/plugins',
            '/api/maps-built/doom',
            '/registry/games/doom/manifest.json',
            '/registry/games/doom/hints.json',
            '/local-assets/doom/manifest.json',
            '/local-assets/doom/maps/a.svg',
        ]);
    });

    it("DEMO-03: the plugin list is the demo plugin only, and a machine's own state is refused", () => {
        const list = (extra: object = {}) =>
            JSON.stringify({
                plugins: [
                    { id: 'other', name: 'Other', credits: [] },
                    { id: 'idtech1', name: 'id Tech 1', credits: [] },
                ],
                foldersError: null,
                job: null,
                hidden: [],
                known: [],
                refused: [],
                installError: null,
                switchesProblem: null,
                reading: [],
                blocks: { problem: null, games: [], folders: [] },
                ...extra,
            });
        const kept = JSON.parse(demoPluginList(list())) as { plugins: Array<{ id: string }> };
        expect(kept.plugins.map(p => p.id)).toEqual(['idtech1']);
        const live = JSON.parse(demoPluginList(list({ reading: [{ gameId: 'g' }] }))) as {
            reading: unknown[];
        };
        expect(live.reading).toEqual([]);
        for (const extra of [
            { refused: [{ id: 'x' }] },
            { hidden: ['x'] },
            { foldersError: 'cannot read /srv/x' },
            { installError: 'boom' },
            { job: { id: 1 } },
            { blocks: { problem: null, games: ['g'], folders: [] } },
            { blocks: { problem: 'damaged', games: [], folders: [] } },
        ]) {
            expect(() => demoPluginList(list(extra))).toThrow(/this machine's/);
        }
        expect(() => demoPluginList(list(), 'absent')).toThrow(/does not list/);
    });

    it("FILES-38: the recording PC's home folder is not in the demo, which keeps the ~", () => {
        const body = JSON.stringify({
            home: '/home/user',
            plugins: [{ id: 'idtech1', files: { places: [{ folder: '~/Games/Doom' }] } }],
            blocks: { problem: null, games: [], folders: [] },
        });
        const kept = demoPluginList(body);
        expect(kept).toContain('~/Games/Doom');
        expect(kept).not.toContain('/home/user');
        expect(JSON.parse(kept)).not.toHaveProperty('home');
    });

    it("DEMO-75: a refusal for this machine's state says which plugin and why, cut short", () => {
        const base = {
            plugins: [{ id: 'idtech1' }],
            blocks: { problem: null, games: [], folders: [] },
        };
        const message = (extra: object): string => {
            try {
                demoPluginList(JSON.stringify({ ...base, ...extra }));
            } catch (e) {
                return e instanceof Error ? e.message : String(e);
            }
            throw new Error('expected a refusal');
        };
        const two = message({
            refused: [
                {
                    name: 'alpha',
                    version: '9.9.9-secret',
                    reason: 'invalid manifest:\n  id  missing',
                },
                { name: 'beta', version: null, reason: 'needs sdk 0.9' },
            ],
        });
        expect(two).toContain("this machine's refused");
        expect(two).toContain('alpha: invalid manifest: id missing');
        expect(two).toContain('beta: needs sdk 0.9');
        expect(two).not.toContain('9.9.9-secret');
        const long = message({
            refused: Array.from({ length: 40 }, (_, i) => ({
                name: `plugin-${i}`,
                version: '1',
                reason: 'x'.repeat(500),
            })),
        });
        expect(long).toContain('plugin-0:');
        expect(long).not.toContain('x'.repeat(81));
        expect(long.length).toBeLessThan(400);
        expect(message({ installError: 'boom' })).toContain('boom');
        expect(message({ refused: ['bare'] })).toMatch(/refused/);
    });

    it("DEMO-16: the opening is hello, state:full, pack:views in that order, the PC's name replaced", () => {
        const seen = new Map<string, Record<string, unknown>>([
            ['pack:views', { type: 'pack:views' }],
            ['state:full', { type: 'state:full' }],
            ['hello', { type: 'hello', hostname: PC }],
        ]);
        const out = orderedOpening(seen);
        expect(out.map(m => m.type)).toEqual(['hello', 'state:full', 'pack:views']);
        expect(out[0]?.hostname).toBe('demo');
        seen.delete('state:full');
        expect(() => orderedOpening(seen)).toThrow(/no state:full/);
    });
});
