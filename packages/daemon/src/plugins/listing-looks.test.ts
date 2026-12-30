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
