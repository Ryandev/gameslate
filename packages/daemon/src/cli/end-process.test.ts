import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RESTART_TO_UPDATE } from '../updates/tester-updater.js';
import { ListingLooks, type ListingDisk } from '../plugins/listing-looks.js';
import type { LookAsk, LookFound } from '../plugins/listing-look.js';
import { posixHost } from '../game-folders/folder-host.js';
import { endProcess } from './end-process.js';

/* The end of the daemon's shutdown (docs/specs/settings.md, SETTINGS-863): a look stuck on a drive
 * that stopped answering would make process.exit wait for its thread for ever. */

const NOTHING: LookAsk = { games: [], plugins: [], blockedFolders: [] };

/* a disk that never answers a look */
const stuckDisk = (): ListingDisk => ({
    live: () => ({ host: posixHost }),
    look: () => new Promise<LookFound>(() => {}),
});

describe('SETTINGS-863: the daemon ends even when a look at the disk is held', () => {
    it('SETTINGS-863: with a look held it is ended by force, with the exit code it was given', () => {
        const looks = new ListingLooks(stuckDisk(), () => 0);
        /* never answered: the look stays held for the test */
        void looks.current(() => NOTHING);
        const exit = vi.fn();
        const forceExit = vi.fn();
        endProcess(RESTART_TO_UPDATE, looks, { exit, forceExit, log: () => {} });
        expect(forceExit).toHaveBeenCalledExactlyOnceWith(RESTART_TO_UPDATE);
        expect(exit).not.toHaveBeenCalled();
    });

    it('SETTINGS-863: the force is said in the log', () => {
        const looks = new ListingLooks(stuckDisk(), () => 0);
        /* never answered: the look stays held for the test */
        void looks.current(() => NOTHING);
        const log = vi.fn();
        endProcess(0, looks, { exit: vi.fn(), forceExit: vi.fn(), log });
        expect(log).toHaveBeenCalledOnce();
    });

    it('SETTINGS-863: with nothing held it exits as it always did', () => {
        const looks = new ListingLooks(stuckDisk(), () => 0);
        const exit = vi.fn();
        const forceExit = vi.fn();
        endProcess(0, looks, { exit, forceExit, log: () => {} });
        expect(exit).toHaveBeenCalledExactlyOnceWith(0);
        expect(forceExit).not.toHaveBeenCalled();
    });

    it('SETTINGS-863: the daemon ends its shutdown through it, with its own looks', () => {
        const source = fs.readFileSync(path.join(import.meta.dirname, 'cli.ts'), 'utf8');
        expect(source).toMatch(/endProcess\(exitCode, control\.looks\)/);
        expect(source).not.toMatch(/daemon\.stop\(\);\s*process\.exit\(exitCode\)/);
    });
});
