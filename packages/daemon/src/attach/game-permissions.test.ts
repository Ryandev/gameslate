import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    GamePermissions,
    MAX_GAMES,
    PERMISSIONS_DAMAGED,
    PERMISSIONS_FULL,
    PERMISSIONS_UNREADABLE,
    PERMISSIONS_UNWRITABLE,
    recordOf,
    seenOf,
    type GameRecord,
    type PermissionContent,
} from './game-permissions.js';

let dir: string;
let lines: string[];
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-perm-store-'));
    lines = [];
});
afterEach(() => {
    fs.chmodSync(dir, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
});

const file = () => path.join(dir, 'permissions.json');
const store = () => new GamePermissions(dir, line => lines.push(line));
const off: GameRecord = { read: false, live: true, filesAgain: false };
const content = (games: [string, GameRecord][], held: [string, ('live' | 'assets')[]][] = []) =>
    ({
        games: new Map(games),
        held: new Map(held.map(([id, f]) => [id, new Set(f)])),
        noMaps: new Set<string>(),
    }) satisfies PermissionContent;
const read = (s: GamePermissions) => {
    const now = s.now();
    if (now.kind !== 'ok') throw new Error(`expected ok: ${now.reason}`);
    return now;
};

describe('the per-game permission store', () => {
    it('SETTINGS-264: keeps what it is given, whole, and reads it back after a restart', () => {
        const s = store();
        const next = content(
            [
                ['zelda', off],
                ['doom', { read: true, live: false, filesAgain: true }],
            ],
            [['plug', ['assets']]],
        );
        expect(s.write(next)).toBeNull();
        const back = read(store());
        expect(back.stored).toBe(true);
        expect(recordOf(back.content, 'zelda')).toEqual(off);
        expect(recordOf(back.content, 'doom')).toEqual({
            read: true,
            live: false,
            filesAgain: true,
        });
        expect([...(back.content.held.get('plug') ?? [])]).toEqual(['assets']);
        expect(fs.existsSync(`${file()}.tmp`)).toBe(false);
    });

    it('keeps only what deviates from the defaults, so a game turned back on leaves no record', () => {
        const s = store();
        expect(s.write(content([['zelda', off]]))).toBeNull();
        expect(
            s.write(content([['zelda', { read: true, live: true, filesAgain: false }]])),
        ).toBeNull();
        expect(JSON.parse(fs.readFileSync(file(), 'utf8'))).toEqual({
            version: 1,
            games: {},
            held: {},
            /* what the old files held at the first write (SETTINGS-295): none here */
            legacy: { games: [], off: {} },
        });
    });

    it('is written owner-only', () => {
        store().write(content([['zelda', off]]));
        expect(fs.statSync(file()).mode & 0o077).toBe(0);
    });

    it('refuses more than the most games, and writes nothing', () => {
        const many = Array.from({ length: MAX_GAMES + 1 }, (_, i): [string, GameRecord] => [
            `g${i}`,
            off,
        ]);
        expect(store().write(content(many))).toBe(PERMISSIONS_FULL);
        expect(fs.existsSync(file())).toBe(false);
        expect(store().write(content(many.slice(1)))).toBeNull();
    });

    it('says the disk refused it, and logs why with the path, never in the reason', () => {
        fs.chmodSync(dir, 0o500);
        const s = store();
        expect(s.write(content([['zelda', off]]))).toBe(PERMISSIONS_UNWRITABLE);
        expect(lines.some(l => l.includes(file()))).toBe(true);
        expect(PERMISSIONS_UNWRITABLE).not.toContain(dir);
    });

    it('reads a file that is not JSON as damaged, in fixed words, logged once with the path', () => {
        fs.writeFileSync(file(), '{ "games": ');
        const s = store();
        expect(s.now()).toEqual({ kind: 'problem', reason: PERMISSIONS_DAMAGED });
        expect(lines).toHaveLength(1);
        s.now();
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain(file());
        expect(PERMISSIONS_DAMAGED).not.toContain(dir);
    });

    it('reads a file with a field it does not know, or the wrong version, as damaged', () => {
        fs.writeFileSync(file(), JSON.stringify({ version: 1, games: {}, held: {}, extra: 1 }));
        expect(store().now().kind).toBe('problem');
        fs.writeFileSync(file(), JSON.stringify({ version: 2, games: {}, held: {} }));
        expect(store().now().kind).toBe('problem');
        fs.writeFileSync(
            file(),
            JSON.stringify({ version: 1, games: { g: { read: 'yes' } }, held: {} }),
        );
        expect(store().now().kind).toBe('problem');
    });

    it('reads a file it cannot open as unreadable, not as the first run', () => {
        fs.mkdirSync(file());
        expect(store().now()).toEqual({ kind: 'problem', reason: PERMISSIONS_UNREADABLE });
    });

    it('does not repair a damaged file by writing over it: the caller must decide', () => {
        fs.writeFileSync(file(), '{ nope');
        const s = store();
        s.now();
        expect(fs.readFileSync(file(), 'utf8')).toBe('{ nope');
    });
});

describe('a hand-made key is never written where the store cannot read it back (#546 finding 21)', () => {
    const FOREIGN = 'not a plugin id!';

    it('SETTINGS-303: content its own schema would refuse is not renamed over the store, and the store stays as it was', () => {
        const s = store();
        expect(s.write(content([['zelda', off]]))).toBeNull();
        const before = fs.readFileSync(file(), 'utf8');
        expect(s.write(content([['zelda', off]], [[FOREIGN, ['live']]]))).toBe(
            PERMISSIONS_UNWRITABLE,
        );
        expect(fs.readFileSync(file(), 'utf8')).toBe(before);
        expect(s.now().kind).toBe('ok');
        expect(fs.existsSync(`${file()}.tmp`)).toBe(false);
    });

    it('SETTINGS-303: a key of plugins.json that is no plugin id is left out of the migration and said once, without its text', () => {
        fs.writeFileSync(
            path.join(dir, 'plugins.json'),
            JSON.stringify({ off: { [FOREIGN]: ['live'], real: ['assets'] } }),
        );
        const s = store();
        const now = read(s);
        expect([...now.content.held.keys()]).toEqual(['real']);
        read(s);
        const said = lines.filter(l => l.includes('no plugin id'));
        expect(said).toHaveLength(1);
        expect(said[0]).not.toContain(FOREIGN);
        /* and the first write after it still holds */
        expect(s.write(now.content)).toBeNull();
        expect(read(store()).stored).toBe(true);
    });

    it('SETTINGS-303: a key an older Mabel adds to plugins.json that is no plugin id is not absorbed', () => {
        const s = store();
        expect(s.write(content([]))).toBeNull();
        expect(s.rememberLegacy()).toBeNull();
        fs.writeFileSync(
            path.join(dir, 'plugins.json'),
            JSON.stringify({ off: { [FOREIGN]: ['live'], real: ['live'] } }),
        );
        expect(s.absorbLegacy()).toEqual({ kind: 'absorbed' });
        const now = read(store());
        expect([...now.content.held.keys()]).toEqual(['real']);
    });
});

describe('the same permissions are the same text, whatever order they came in', () => {
    const mixed = (order: (ids: string[]) => string[]): PermissionContent => ({
        games: new Map(order(['a', 'b', 'c']).map(id => [id, off])),
        held: new Map(order(['p', 'q', 'r']).map(id => [id, new Set(['live', 'assets'] as const)])),
        noMaps: new Set(order(['x', 'y', 'z'])),
    });

    it('SETTINGS-264: games, held switches and "no maps" are kept sorted', () => {
        expect(store().write(mixed(ids => [...ids].reverse()))).toBeNull();
        const text = fs.readFileSync(file(), 'utf8');
        const kept = JSON.parse(text) as { games: object; held: object; noMaps: string[] };
        expect(Object.keys(kept.games)).toEqual(['a', 'b', 'c']);
        expect(Object.keys(kept.held)).toEqual(['p', 'q', 'r']);
        expect(kept.noMaps).toEqual(['x', 'y', 'z']);
        expect(store().write(mixed(ids => ids))).toBeNull();
        expect(fs.readFileSync(file(), 'utf8')).toBe(text);
    });

    it('SETTINGS-264: a plugin with nothing held off leaves no entry', () => {
        expect(store().write(content([], [['plug', []]]))).toBeNull();
        expect(JSON.parse(fs.readFileSync(file(), 'utf8')).held).toEqual({});
    });

    it('SETTINGS-295: what the old files hold is one thing however an older Mabel ordered it', () => {
        const seen = seenOf({
            kind: 'ok',
            blockedGames: ['c', 'a', 'b'],
            off: { r: ['live'], p: [], q: ['live', 'assets'] },
        });
        expect(seen.games).toEqual(['a', 'b', 'c']);
        expect(Object.entries(seen.off)).toEqual([
            ['q', ['assets', 'live']],
            ['r', ['live']],
        ]);
    });
});

describe('what an older Mabel changed since the last write (SETTINGS-295)', () => {
    const plugins = (value: Record<string, string[]>) =>
        fs.writeFileSync(path.join(dir, 'plugins.json'), JSON.stringify({ off: value }));

    it('SETTINGS-295: says nothing changed with no store, the same old files, or damaged ones', () => {
        expect(store().absorbLegacy()).toEqual({ kind: 'nothing' });
        expect(fs.existsSync(file())).toBe(false);
        /* a store from before the old files were recorded */
        fs.writeFileSync(file(), JSON.stringify({ version: 1, games: {}, held: {} }));
        plugins({ plug: ['live'] });
        expect(store().absorbLegacy()).toEqual({ kind: 'nothing' });
        expect(store().rememberLegacy()).toBeNull();
        expect(store().absorbLegacy()).toEqual({ kind: 'nothing' });
        fs.writeFileSync(path.join(dir, 'plugins.json'), '{ nope');
        expect(store().absorbLegacy()).toEqual({ kind: 'nothing' });
        expect(read(store()).content.held.size).toBe(0);
    });

    it('SETTINGS-295: with the store damaged it says why, and the store stays as it was', () => {
        fs.writeFileSync(file(), '{ nope');
        plugins({ plug: ['live'] });
        const damaged = { kind: 'problem', reason: PERMISSIONS_DAMAGED };
        expect(store().absorbLegacy()).toEqual(damaged);
        expect(store().rememberLegacy()).toBe(PERMISSIONS_DAMAGED);
        expect(fs.readFileSync(file(), 'utf8')).toBe('{ nope');
    });

    it('SETTINGS-295: a change the disk refuses is said, not taken as absorbed', () => {
        expect(store().write(content([['zelda', off]]))).toBeNull();
        plugins({ plug: ['live'] });
        fs.chmodSync(dir, 0o500);
        expect(store().absorbLegacy()).toEqual({ kind: 'problem', reason: PERMISSIONS_UNWRITABLE });
    });

    it('SETTINGS-295: only the switch turned off since comes in, never one the player turned on here', () => {
        plugins({ plug: ['live'] });
        /* kept with live on again: the old file still says it is off */
        expect(store().write(content([['zelda', off]]))).toBeNull();
        plugins({ plug: ['assets', 'live'] });
        expect(store().absorbLegacy()).toEqual({ kind: 'absorbed' });
        expect([...(read(store()).content.held.get('plug') ?? [])]).toEqual(['assets']);
    });

    it('SETTINGS-295: before the first write nothing is recorded, and the same old files are not written again', () => {
        plugins({ plug: ['live'] });
        expect(store().rememberLegacy()).toBeNull();
        expect(fs.existsSync(file())).toBe(false);
        expect(store().write(content([['zelda', off]]))).toBeNull();
        const first = fs.statSync(file()).ino;
        /* held by a second name, so a new file can't take its number */
        fs.linkSync(file(), path.join(dir, 'first'));
        expect(store().rememberLegacy()).toBeNull();
        expect(fs.statSync(file()).ino).toBe(first);
    });
});

describe('a store that is not what was asked', () => {
    it('SETTINGS-261: a write that reads back as what was there before is not kept', () => {
        expect(store().write(content([['zelda', off]]))).toBeNull();
        /* the disk says yes and changes nothing */
        const rename = vi.spyOn(fs, 'renameSync').mockImplementation(() => {});
        try {
            expect(store().write(content([['doom', off]]))).toBe(PERMISSIONS_UNWRITABLE);
        } finally {
            rename.mockRestore();
        }
        expect([...read(store()).content.games.keys()]).toEqual(['zelda']);
    });

    it('SETTINGS-264: a file holding more than the most games is damaged, not cut', () => {
        const games = Object.fromEntries(
            Array.from({ length: MAX_GAMES + 1 }, (_, nth) => [`g${nth}`, off]),
        );
        fs.writeFileSync(file(), JSON.stringify({ version: 1, games, held: {} }));
        expect(store().now()).toEqual({ kind: 'problem', reason: PERMISSIONS_DAMAGED });
    });
});
