import { describe, expect, it } from 'vitest';
import {
    permissionStatus,
    type AnswerKind,
    type PermissionInputs,
    type PermissionStatus,
} from './permission-status.js';

const on = (folder: string) => ({ folder, on: true, sharedWith: [] });
const off = (folder: string) => ({ folder, on: false, sharedWith: [] });
const sharing = [
    { gameId: 'x', title: 'X' },
    { gameId: 'y', title: 'Y' },
];

const base: PermissionInputs = {
    damaged: null,
    read: true,
    live: true,
    folders: [on('~/Games/a')],
    answer: 'allow',
    coversAllBuilds: true,
    paused: false,
};
const statusOf = (change: Partial<PermissionInputs>): PermissionStatus =>
    permissionStatus({ ...base, ...change }).status;

describe('the status of a game, one function (SETTINGS-252)', () => {
    it('SETTINGS-254: row 3 of the matrix: an Allow with the live switch off is never Allowed', () => {
        expect(statusOf({ live: false })).not.toBe('allowed');
        /* a folder still on: reads files, not the game: partly */
        expect(statusOf({ live: false })).toBe('partly-allowed');
        /* nothing left on: blocked */
        expect(statusOf({ live: false, folders: [off('~/Games/a')] })).toBe('blocked');
        expect(statusOf({ live: false, folders: [] })).toBe('blocked');
    });

    it('SETTINGS-254: row 7: a block with an Allow and live on is Blocked', () => {
        expect(statusOf({ read: false, answer: 'allow', live: true })).toBe('blocked');
    });

    it('SETTINGS-254: row 9: a block with live off is Blocked, whatever the answer', () => {
        const answers: AnswerKind[] = ['none', 'allow', 'never', 'mixed'];
        for (const answer of answers)
            expect(statusOf({ read: false, live: false, answer })).toBe('blocked');
    });

    it('SETTINGS-253: Allowed only with the main switch, live and every folder on', () => {
        expect(statusOf({})).toBe('allowed');
        expect(statusOf({ folders: [] })).toBe('allowed');
        expect(statusOf({ folders: [on('~/a'), off('~/b')] })).toBe('partly-allowed');
        expect(statusOf({ live: false })).toBe('partly-allowed');
        expect(statusOf({ read: false })).toBe('blocked');
    });

    it('every switch off is Blocked, however the last one went off', () => {
        expect(statusOf({ live: false, folders: [off('~/a'), off('~/b')] })).toBe('blocked');
        expect(statusOf({ live: true, folders: [off('~/a')] })).toBe('partly-allowed');
    });

    it('SETTINGS-255: Allow for some builds and Never for others is Partly allowed', () => {
        expect(statusOf({ answer: 'mixed' })).toBe('partly-allowed');
    });

    it('SETTINGS-255: an Allow that covers only some of the builds the game lists is Partly allowed', () => {
        expect(statusOf({ coversAllBuilds: false })).toBe('partly-allowed');
        /* without an Allow the builds are moot: it asks first, and a Never is Blocked */
        expect(statusOf({ answer: 'none', coversAllBuilds: false })).toBe('asks-first');
        expect(statusOf({ answer: 'never', coversAllBuilds: false })).toBe('blocked');
    });

    it('SETTINGS-256: no answer, or an update pause, Asks first; a Never is Blocked', () => {
        expect(statusOf({ answer: 'none' })).toBe('asks-first');
        expect(statusOf({ paused: true })).toBe('asks-first');
        expect(statusOf({ answer: 'never' })).toBe('blocked');
        /* a pause on a game with nothing on is still Blocked: nothing could read after a yes */
        expect(statusOf({ paused: true, live: false, folders: [] })).toBe('blocked');
    });

    it('SETTINGS-256: Asks first needs something on that could read after a yes', () => {
        expect(statusOf({ answer: 'none', live: false })).toBe('asks-first');
        expect(statusOf({ answer: 'none', live: false, folders: [off('~/a')] })).toBe('blocked');
    });

    it('a Never shows the main switch off, so turning it on is the move', () => {
        const view = permissionStatus({ ...base, answer: 'never' });
        expect(view.switches.read).toEqual({ on: false, usable: true });
    });

    it('a damaged file is Blocked, says why, and no switch is usable or on', () => {
        const view = permissionStatus({ ...base, damaged: 'the file is damaged' });
        expect(view.status).toBe('blocked');
        expect(view.problem).toBe('the file is damaged');
        const all = [view.switches.read, view.switches.live, ...view.switches.folders];
        expect(all.length).toBe(3);
        for (const s of all) expect(s).toMatchObject({ on: false, usable: false });
    });

    it('the switches shown are the inputs: folder names and how many games share them', () => {
        const view = permissionStatus({
            ...base,
            folders: [{ folder: '~/Games/a', on: true, sharedWith: sharing }, off('~/Games/b')],
        });
        expect(view.switches.folders).toEqual([
            { folder: '~/Games/a', sharedWith: sharing, on: true, usable: true },
            { folder: '~/Games/b', sharedWith: [], on: false, usable: true },
        ]);
        expect(view.problem).toBeNull();
    });
});
