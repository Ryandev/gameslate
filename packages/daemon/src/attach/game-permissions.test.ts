import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    GamePermissions,
    MAX_GAMES,
    PERMISSIONS_DAMAGED,
    PERMISSIONS_FULL,
    PERMISSIONS_UNREADABLE,
    PERMISSIONS_UNWRITABLE,
    recordOf,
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

    it('SETTINGS-303: a key an older GameSlate adds to plugins.json that is no plugin id is not absorbed', () => {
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
