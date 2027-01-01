import { describe, expect, it, vi } from 'vitest';
import { posixHost } from '../game-folders/folder-host.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { windowsHost } from '../game-folders/windows-rule.js';
import type { KnownFoldersState } from '../game-folders/windows-known-folders.js';
import { lookForListing, type LookAsk, type LookFound } from './listing-look.js';
import { ListingLooks, type ListingDisk } from './listing-looks.js';

/* the stamp of a look is what it was true of (SETTINGS-860, FILES-19) */

const NOTHING: LookAsk = { games: [], plugins: [], blockedFolders: [] };

const knownAt = (documents: string): KnownFoldersState => ({
    kind: 'known',
    folders: { ownFiles: [documents], steam: [] },
});

describe('SETTINGS-860: a look is not kept past a change of where the player’s own folders are', () => {
    it('SETTINGS-860: on Windows, a look under way does not serve a request made after Documents moved', async () => {
        let known = knownAt('C:\\Users\\p\\Documents');
        const host = windowsHost({}, undefined, () => known);
        const found = lookForListing(
            gameFolderRoots('/home/user', () => {}, posixHost),
            NOTHING,
            () => {},
        );
        const waiting: Array<(f: LookFound) => void> = [];
        const asked = vi.fn();
        const disk: ListingDisk = {
            live: () => ({ host }),
            look: () => {
                asked();
                return new Promise<LookFound>(resolve => waiting.push(resolve));
            },
        };
        const looks = new ListingLooks(disk, () => 0);
        const first = looks.current(() => NOTHING);
        await vi.waitFor(() => expect(waiting).toHaveLength(1));
        known = knownAt('D:\\Moved\\Documents');
        const second = looks.current(() => NOTHING);
        waiting[0]?.(found);
        /* the first request's own stamp is stale too: both are served by the next look */
        await vi.waitFor(() => expect(waiting).toHaveLength(2));
        waiting[1]?.(found);
        await Promise.all([first, second]);
        expect(asked).toHaveBeenCalledTimes(2);
    });

    it('SETTINGS-860: a look is shared while the answer has not changed', async () => {
        const known = knownAt('C:\\Users\\p\\Documents');
        const host = windowsHost({}, undefined, () => known);
        const found = lookForListing(
            gameFolderRoots('/home/user', () => {}, posixHost),
            NOTHING,
            () => {},
        );
        const asked = vi.fn();
        const disk: ListingDisk = {
            live: () => ({ host }),
            look: () => {
                asked();
                return Promise.resolve(found);
            },
        };
        const looks = new ListingLooks(disk, () => 0);
        await Promise.all([looks.current(() => NOTHING), looks.current(() => NOTHING)]);
        expect(asked).toHaveBeenCalledTimes(1);
    });
});

describe('STEAMENTRY-31: no look starts once Mabel has agreed to restart', () => {
    it('STEAMENTRY-31: a new request and one waiting for its turn are refused, and nothing is held', async () => {
        let known = knownAt('C:\\Users\\p\\Documents');
        const host = windowsHost({}, undefined, () => known);
        const found = lookForListing(
            gameFolderRoots('/home/user', () => {}, posixHost),
            NOTHING,
            () => {},
        );
        const waiting: Array<(f: LookFound) => void> = [];
        const looks = new ListingLooks(
            {
                live: () => ({ host }),
                look: () => new Promise<LookFound>(resolve => waiting.push(resolve)),
            },
            () => 0,
        );
        const first = looks.current(() => NOTHING);
        /* this one needs a look of its own, once the first has ended */
        known = knownAt('D:\\Moved\\Documents');
        const second = looks.current(() => NOTHING);
        looks.stopLooking();
        waiting[0]?.(found);
        await expect(second).rejects.toThrow(/restarting/);
        await expect(first).rejects.toThrow(/restarting/);
        await expect(looks.current(() => NOTHING)).rejects.toThrow(/restarting/);
        expect(waiting).toHaveLength(1);
        expect(looks.held()).toBe(false);
    });
});
