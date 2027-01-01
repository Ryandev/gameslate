import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RESTART_STATUS } from './stop.js';
import { ListingLooks, type ListingDisk } from '../plugins/listing-looks.js';
import type { LookAsk, LookFound } from '../plugins/listing-look.js';
import { posixHost } from '../game-folders/folder-host.js';
import { endProcess, LOOK_GRACE_MS } from './end-process.js';

/* The end of the daemon's shutdown (docs/specs/settings.md, SETTINGS-891): a look stuck on a drive
 * that stopped answering would make process.exit wait for its thread for ever. */

const NOTHING: LookAsk = { games: [], plugins: [], blockedFolders: [] };

/* a disk that never answers a look */
const stuckDisk = (): ListingDisk => ({
    live: () => ({ host: posixHost }),
    look: () => new Promise<LookFound>(() => {}),
});

/* a clock the test steps: each sleep moves it by what was asked */
const clock = () => {
    let at = 0;
    return { now: () => at, sleep: (ms: number) => Promise.resolve(void (at += ms)) };
};

describe('SETTINGS-891: the daemon ends even when a look at the disk is held', () => {
    it('SETTINGS-891: a look still held after the grace is ended by force, with the exit code it was given', async () => {
        const looks = new ListingLooks(stuckDisk(), () => 0);
        /* never answered: the look stays held for the test */
        void looks.current(() => NOTHING);
        const exit = vi.fn();
        const forceExit = vi.fn();
        await endProcess(() => RESTART_STATUS, looks, {
            exit,
            forceExit,
            log: () => {},
            ...clock(),
        });
        expect(forceExit).toHaveBeenCalledExactlyOnceWith(RESTART_STATUS);
        expect(exit).not.toHaveBeenCalled();
    });

    it('SETTINGS-891: a look that ends within the grace is waited for, and the code is kept', async () => {
        let held = true;
        const c = clock();
        const sleeps: number[] = [];
        const exit = vi.fn();
        const forceExit = vi.fn();
        await endProcess(
            () => RESTART_STATUS,
            { held: () => held },
            {
                exit,
                forceExit,
                log: () => {},
                now: c.now,
                sleep: async ms => {
                    sleeps.push(ms);
                    await c.sleep(ms);
                    if (sleeps.length === 3) held = false;
                },
            },
        );
        expect(exit).toHaveBeenCalledExactlyOnceWith(RESTART_STATUS);
        expect(forceExit).not.toHaveBeenCalled();
    });

    it('SETTINGS-891: the wait is no longer than the grace', async () => {
        const c = clock();
        await endProcess(
            () => 0,
            { held: () => true },
            {
                exit: vi.fn(),
                forceExit: vi.fn(),
                log: () => {},
                ...c,
            },
        );
        expect(c.now()).toBe(LOOK_GRACE_MS);
    });

    it('SETTINGS-891: the force is said in the log', async () => {
        const looks = new ListingLooks(stuckDisk(), () => 0);
        /* never answered: the look stays held for the test */
        void looks.current(() => NOTHING);
        const log = vi.fn();
        await endProcess(() => 0, looks, { exit: vi.fn(), forceExit: vi.fn(), log, ...clock() });
        expect(log).toHaveBeenCalledOnce();
    });

    it('SETTINGS-891: with nothing held it exits at once, as it always did', async () => {
        const looks = new ListingLooks(stuckDisk(), () => 0);
        const exit = vi.fn();
        const forceExit = vi.fn();
        const c = clock();
        await endProcess(() => 0, looks, { exit, forceExit, log: () => {}, ...c });
        expect(exit).toHaveBeenCalledExactlyOnceWith(0);
        expect(forceExit).not.toHaveBeenCalled();
        expect(c.now()).toBe(0);
    });

    it('SETTINGS-891: the daemon ends its shutdown through it, with its own looks', () => {
        const source = fs.readFileSync(path.join(import.meta.dirname, 'cli.ts'), 'utf8');
        expect(source).toMatch(/end: status => endProcess\(status, control\.looks\)/);
        expect(source).not.toMatch(/daemon\.stop\(\);\s*process\.exit\(/);
    });
});
