import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiscResponse } from '@mabelguide/sdk';
import { render } from '../testing/render.js';
import { DiscLine, useDisc } from './DiscLine.js';

/* The game disc's line in Settings (docs/specs/windows-installer.md, DISC-01..04). */

type Show = 'problems' | 'read';

function Probe({ show, live = true }: { show: Show; live?: boolean }) {
    return <DiscLine disc={useDisc(live)} show={show} live={live} />;
}

function answering(body: () => DiscResponse | null) {
    const fetch = vi.fn((url: string) => {
        const now = body();
        return Promise.resolve(
            url === '/api/disc' && now !== null
                ? new Response(JSON.stringify(now))
                : new Response('{}', { status: 500 }),
        );
    });
    vi.stubGlobal('fetch', fetch);
    return fetch;
}

async function shown(body: DiscResponse | null, show: Show, live = true) {
    answering(() => body);
    const r = render(<Probe show={show} live={live} />);
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    return { text: r.text(), problem: r.container.querySelector('.disc-line-problem') !== null };
}

const NONE: DiscResponse = {
    disc: {
        kind: 'none',
        folders: ['~/Games/PSX'],
        unreadable: [],
        otherVersions: [],
        otherForms: [],
        otherRegions: [],
        reads: ['.cue', '.bin'],
        notNamed: 0,
    },
};
const FOUND: DiscResponse = {
    disc: { kind: 'found', game: 'A Game', file: 'Game.cue', folder: '~/Games/PSX' },
};
const NO_DISC =
    "Mabel didn't find a game disc. Put your disc's files in ~/Games/PSX, and it finds it by itself.";

describe('the game disc line', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('DISC-02: names the disc found in Connection, as a plain line; beside the QR code, nothing', async () => {
        expect(await shown(FOUND, 'read')).toEqual({
            text: 'Game disc: A Game (Game.cue in ~/Games/PSX)',
            problem: false,
        });
        expect((await shown(FOUND, 'problems')).text).toBe('');
    });

    it('DISC-03: none or several is said beside the QR code, marked as a problem, and once: not in Connection too', async () => {
        expect(await shown(NONE, 'problems')).toEqual({ text: NO_DISC, problem: true });
        expect((await shown(NONE, 'read')).text).toBe('');
        const several: DiscResponse = { disc: { kind: 'several', files: ['A.cue', 'B.cue'] } };
        expect((await shown(several, 'problems')).text).toBe(
            'Mabel found more than one game disc: A.cue, B.cue. Keep one in the game folders.',
        );
    });

    it("DISC-03: says the files it couldn't read and another version of the game, and when there is no folder to look in", async () => {
        const notRead: DiscResponse = {
            disc: {
                kind: 'none',
                folders: [],
                unreadable: ['Game.bin'],
                otherVersions: ['Other.cue'],
                otherForms: [],
                otherRegions: [],
                reads: ['.cue', '.bin'],
                notNamed: 0,
            },
        };
        expect((await shown(notRead, 'problems')).text).toBe(
            "Mabel has no game folder to look for a disc in: no loaded plugin names one it may read. It found Other.cue: a version of the game its plugin doesn't read yet. It couldn't read Game.bin: Mabel.log says why.",
        );
    });

    it('DISC-23, DISC-24: a disc in a form Mabel cannot read, and one of another region, are named for what they are (the phone’s notice and Settings say the same words)', async () => {
        const body: DiscResponse = {
            disc: {
                kind: 'none',
                folders: ['~/Games/PSX'],
                unreadable: [],
                otherVersions: [],
                otherForms: [{ file: 'Game.chd', form: '.chd' }],
                otherRegions: [{ file: 'Euro.bin', region: 'Europe', reads: 'US' }],
                reads: ['.cue', '.bin'],
                notNamed: 0,
            },
        };
        expect((await shown(body, 'problems')).text).toBe(
            `${NO_DISC} Game.chd: this is a .chd. Mabel reads .cue and .bin files. Euro.bin: this is the European disc. Mabel reads the US one.`,
        );
    });

    it('DISC-23, DISC-27: the forms said are the game’s own, and the files not named are counted', async () => {
        const body: DiscResponse = {
            disc: {
                kind: 'none',
                folders: [],
                unreadable: [],
                otherVersions: [],
                otherForms: [{ file: 'Game.rvz', form: '.rvz' }],
                otherRegions: [],
                reads: ['.iso'],
                notNamed: 4,
            },
        };
        const { text } = await shown(body, 'problems');
        expect(text).toContain('Game.rvz: this is a .rvz. Mabel reads .iso files.');
        expect(text).not.toContain('.cue');
        expect(text).toContain("And 4 more it didn't use.");
    });

    it("DISC-04: a disc the setting names says so; one that isn't there is a problem", async () => {
        const named = (there: boolean): DiscResponse => ({
            disc: { kind: 'named', file: 'Game.cue', setting: 'MABEL_DISC', there },
        });
        expect((await shown(named(true), 'read')).text).toBe(
            'Game disc: Game.cue (named by MABEL_DISC)',
        );
        expect(await shown(named(false), 'problems')).toEqual({
            text: "MABEL_DISC names Game.cue, which isn't there: Mabel reads no disc.",
            problem: true,
        });
    });

    it('DISC-01: asks again every 10 s, so a disc put in is seen without reopening Settings', async () => {
        vi.useFakeTimers();
        let now: DiscResponse = NONE;
        const fetch = answering(() => now);
        const r = render(<Probe show="problems" />);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(0);
        });
        expect(r.text()).toBe(NO_DISC);
        now = FOUND;
        await act(async () => {
            await vi.advanceTimersByTimeAsync(9_999);
        });
        expect(fetch).toHaveBeenCalledTimes(1);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1);
        });
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(r.text()).toBe('');
    });

    it('shows nothing where the PC looks for no disc; a failed ask is said in Connection only while connected', async () => {
        expect((await shown({ disc: null }, 'read')).text).toBe('');
        expect((await shown(null, 'read')).text).toBe(
            "The PC didn't say which game disc it reads.",
        );
        expect((await shown(null, 'read', false)).text).toBe('');
        expect((await shown(null, 'problems')).text).toBe('');
    });
});
