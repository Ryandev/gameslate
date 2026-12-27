import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GamePermissions, PERMISSIONS_DAMAGED, recordOf } from './game-permissions.js';
import {
    LEGACY_PLUGINS_DAMAGED,
    applyHeldLive,
    contentFromLegacy,
    dropHeld,
    isHeld,
} from './permission-migration.js';
import { BLOCKS_DAMAGED } from './reading-blocks.js';

/* SETTINGS-266 to 271: today's files become the per-game store; one test per old state */

let dir: string;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-perm-migrate-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const put = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text);
const blocks = (games: string[], folders: string[] = []) =>
    put('reading-blocks.json', JSON.stringify({ games, folders }));
const off = (map: Record<string, string[]>) => put('plugins.json', JSON.stringify({ off: map }));
const store = () => new GamePermissions(dir, () => {});
const okNow = () => {
    const now = store().now();
    if (now.kind !== 'ok') throw new Error(`expected ok, got ${now.reason}`);
    return now;
};

const plugin = (pluginId: string, ...gameIds: string[]) => ({ pluginId, gameIds });

describe('moving the old settings into the per-game store', () => {
    it('SETTINGS-266: no old file and no store is the first run: every game has the defaults', () => {
        const now = okNow();
        expect(now.stored).toBe(false);
        expect(now.content.games.size).toBe(0);
        expect(now.content.held.size).toBe(0);
        expect(recordOf(now.content, 'any')).toEqual({ read: true, live: true, filesAgain: false });
    });

    it('SETTINGS-269: a game on the old block list has its main switch off, others on', () => {
        blocks(['zelda']);
        const { content } = okNow();
        expect(recordOf(content, 'zelda').read).toBe(false);
        expect(recordOf(content, 'doom').read).toBe(true);
    });

    it('SETTINGS-269: a blocked game no plugin offers stays blocked for a plugin added later', () => {
        blocks(['gone-game']);
        const { content } = okNow();
        const later = applyHeldLive(content, [plugin('new-plugin', 'gone-game')]);
        expect(recordOf(later, 'gone-game').read).toBe(false);
    });

    it('a plugin with "Read the live game" off gives each of its games live off', () => {
        off({ p: ['live'] });
        const { content } = okNow();
        const applied = applyHeldLive(content, [plugin('p', 'g1', 'g2'), plugin('q', 'g3')]);
        expect(recordOf(applied, 'g1').live).toBe(false);
        expect(recordOf(applied, 'g2').live).toBe(false);
        expect(recordOf(applied, 'g3').live).toBe(true);
        /* the hold stays: a game a later version adds is off too (SETTINGS-298) */
        expect(isHeld(applied, 'p', 'live')).toBe(true);
    });

    it('live on (or the plugin absent from the old file) leaves each game live', () => {
        off({ p: [] });
        const applied = applyHeldLive(okNow().content, [plugin('p', 'g1'), plugin('q', 'g2')]);
        expect(recordOf(applied, 'g1').live).toBe(true);
        expect(recordOf(applied, 'g2').live).toBe(true);
    });

    it('applying live off never turns anything on, or loses a block', () => {
        blocks(['g1']);
        off({ p: ['live'] });
        const applied = applyHeldLive(okNow().content, [plugin('p', 'g1')]);
        expect(recordOf(applied, 'g1')).toEqual({ read: false, live: false, filesAgain: false });
    });

    it('a plugin with maps off is held, until each folder is blocked and it is dropped', () => {
        off({ p: ['assets'] });
        const { content } = okNow();
        expect(isHeld(content, 'p', 'assets')).toBe(true);
        expect(isHeld(content, 'q', 'assets')).toBe(false);
        /* the hold is not lost by applying the live switch */
        expect(isHeld(applyHeldLive(content, [plugin('p', 'g')]), 'p', 'assets')).toBe(true);
        expect(isHeld(dropHeld(content, 'p', 'assets'), 'p', 'assets')).toBe(false);
    });

    it('a plugin that is not loaded keeps its hold, and a loaded one does not touch it', () => {
        off({ away: ['live', 'assets'] });
        const applied = applyHeldLive(okNow().content, [plugin('p', 'g')]);
        expect(isHeld(applied, 'away', 'live')).toBe(true);
        expect(isHeld(applied, 'away', 'assets')).toBe(true);
        /* later it loads */
        const later = applyHeldLive(applied, [plugin('away', 'ag')]);
        expect(recordOf(later, 'ag').live).toBe(false);
        expect(isHeld(later, 'away', 'live')).toBe(true);
    });

    it('SETTINGS-266: it is idempotent: the same old files give the same store, and applying twice changes nothing', () => {
        blocks(['a', 'b']);
        off({ p: ['live', 'assets'], q: ['live'] });
        const first = okNow().content;
        const second = okNow().content;
        expect(second).toEqual(first);
        const once = applyHeldLive(first, [plugin('p', 'g1'), plugin('q', 'g2')]);
        expect(applyHeldLive(once, [plugin('p', 'g1'), plugin('q', 'g2')])).toEqual(once);
        expect(contentFromLegacy({ kind: 'ok', blockedGames: ['a'], off: {} })).toEqual(
            contentFromLegacy({ kind: 'ok', blockedGames: ['a'], off: {} }),
        );
    });

    it('SETTINGS-266: reading and then saving never changes or deletes an old file', () => {
        blocks(['a'], ['~/Games/x']);
        off({ p: ['live'] });
        const before = ['reading-blocks.json', 'plugins.json'].map(n =>
            fs.readFileSync(path.join(dir, n), 'utf8'),
        );
        const s = store();
        const now = s.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect(s.write(now.content)).toBeNull();
        const after = ['reading-blocks.json', 'plugins.json'].map(n =>
            fs.readFileSync(path.join(dir, n), 'utf8'),
        );
        expect(after).toEqual(before);
        /* and once the store exists, the old files are no longer what is read */
        blocks([]);
        off({});
        const again = okNow();
        expect(again.stored).toBe(true);
        expect(recordOf(again.content, 'a').read).toBe(false);
        expect(isHeld(again.content, 'p', 'live')).toBe(true);
    });

    it('SETTINGS-271: a damaged plugins.json is not migrated: a problem, never guessed from', () => {
        put('plugins.json', '{ not json');
        const now = store().now();
        expect(now).toEqual({ kind: 'problem', reason: LEGACY_PLUGINS_DAMAGED });
    });

    it('a plugins.json of the wrong shape is a problem too', () => {
        put('plugins.json', JSON.stringify({ off: { p: ['everything'] } }));
        expect(store().now().kind).toBe('problem');
    });

    it('SETTINGS-271: a damaged reading-blocks.json is not migrated either', () => {
        put('reading-blocks.json', '{ not json');
        expect(store().now()).toEqual({ kind: 'problem', reason: BLOCKS_DAMAGED });
    });

    it('once the store is written, a damaged old file no longer matters', () => {
        const s = store();
        const now = s.now();
        if (now.kind !== 'ok') throw new Error('expected ok');
        expect(s.write(now.content)).toBeNull();
        put('plugins.json', '{ not json');
        expect(store().now().kind).toBe('ok');
    });

    it('a damaged permissions.json is a problem with fixed words, and no old file rescues it', () => {
        blocks([]);
        put('permissions.json', '{ not json');
        expect(store().now()).toEqual({ kind: 'problem', reason: PERMISSIONS_DAMAGED });
    });
});
