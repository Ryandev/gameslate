import { act } from 'react';
import { describe, expect, it } from 'vitest';
import {
    guardNotNull,
    type InstalledInfo,
    type PluginView,
    type UpdatesResponse,
    type UpdateStatus,
} from '@mabelguide/sdk';
import {
    didNotInstall,
    NO_UPDATES,
    PLUGINS_WRONG_MS,
    pluginsSentences,
    readUpdatesPage,
    SHUT_NOTES,
    updatesPageLooks,
    updatesPageProblems,
    waitsForGame,
    type UpdatesPageExpected,
} from '../../../../tools/windows-path-updates-page.mjs';
import { IDLE_POLL_MS } from '../hooks/usePlugins.js';
import { stateOf } from '../settings/plugin-state.js';
import { pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import {
    PLUGINS_SWITCH_UNREAD,
    SWITCHES_DISAGREE,
    UNREACHED,
    UpdatesSection,
} from './UpdatesSection.js';

/*
 * What the run on a real Windows reads of Settings → Updates (docs/specs/windows.md, WINDOWS-34), here
 * on the page's own markup: a word, a button or a class that changes fails here first.
 */

const NOTES = 'A test build.\n\nThe Map:\n- One thing.';
const ITEMS = ['A test build.', 'The Map', 'One thing.'];
const PLUGINS = { lastCheckAt: 1, lastSuccessAt: 1, failure: null };
const PUT_BACK =
    "Mabel 2.7.0 didn't start, so Mabel 2.6.0 was put back. It won't install by itself again.";

interface Shown {
    installedNotes?: string;
    pluginsOn?: boolean | null;
    error?: string;
    list?: PluginView[];
}

function seen(status: UpdateStatus, on: boolean, shown: Shown = {}) {
    const { installedNotes, pluginsOn = on, error = null, list = [] } = shown;
    const data: UpdatesResponse = {
        updater: true,
        installed: '2.6.0',
        on,
        lastCheckAt: null,
        status,
        staged: null,
        plugins: { ...PLUGINS, on: pluginsOn },
        ...(installedNotes !== undefined && { installedNotes }),
    };
    render(<UpdatesSection data={data} error={error} act={() => {}} mayChange plugins={list} />, {
        attached: true,
    });
    /* as the run does: a shut list says nothing of its lines */
    act(() => document.querySelector<HTMLElement>(SHUT_NOTES)?.click());
    return readUpdatesPage(document);
}

const expected = (over: Partial<UpdatesPageExpected>): UpdatesPageExpected => ({
    on: true,
    installed: '2.6.0',
    says: 'Up to date.',
    plugins: ['All up to date.'],
    notes: null,
    press: [],
    ...over,
});

/** An installed plugin with an update waiting, or none. */
function plugin(id: string, update: Partial<NonNullable<InstalledInfo['update']>> | null) {
    const plain = pluginView();
    guardNotNull(plain.installed, 'the made-up plugin is an installed one');
    const waiting = {
        version: '9.0.0',
        sha256: 'a',
        wants: [],
        automatic: true,
        shown: 'c'.repeat(64),
        waitingForGame: false,
    };
    return {
        ...plain,
        id,
        installed: { ...plain.installed, update: update && { ...waiting, ...update } },
    };
}
const ASKS = { wants: [{ key: 'files:["~/New","*.iso"]', label: 'Read files' }], automatic: false };

describe('WINDOWS-34: Settings → Updates as the Windows run reads it', () => {
    it('with the switch on has nothing to press, and says what is new in the version that runs', () => {
        const page = seen({ kind: 'up-to-date' }, true, { installedNotes: NOTES });
        const notes = { version: '2.6.0', items: ITEMS };
        expect(updatesPageProblems(page, expected({ notes }))).toEqual([]);
        expect(updatesPageProblems(page, expected({}))).toHaveLength(1);
        expect(updatesPageProblems(page, expected({ notes, on: false }))).toHaveLength(1);
    });

    it('opens the notes to read them, and is wrong of a page that still has them shut', () => {
        seen({ kind: 'up-to-date' }, true, { installedNotes: NOTES });
        act(() => document.querySelector<HTMLElement>('.update-notes button')?.click());
        const shut = readUpdatesPage(document);
        const notes = { version: '2.6.0', items: ITEMS };
        expect(shut?.notes).toEqual({ title: "What's new in 2.6.0", items: [] });
        expect(updatesPageProblems(shut, expected({ notes }))).toHaveLength(1);
    });

    it('with the switch off names the version found, what is new in it, and Install', () => {
        const page = seen({ kind: 'available', version: '2.7.0', notes: NOTES }, false);
        const found = expected({
            on: false,
            says: 'Mabel 2.7.0 is available.',
            notes: { version: '2.7.0', items: ITEMS },
            press: ['Install'],
        });
        expect(updatesPageProblems(page, found)).toEqual([]);
        expect(updatesPageProblems(page, { ...found, press: [] })).toHaveLength(1);
        expect(updatesPageProblems(page, { ...found, says: 'Up to date.' })).toHaveLength(1);
    });

    it('WINDOWS-35: says a newer version installs once the game ends, with nothing to press', () => {
        const page = seen({ kind: 'ready', version: '2.7.0', notes: NOTES }, true);
        const waits = waitsForGame({ installed: '2.6.0', version: '2.7.0' });
        expect(updatesPageProblems(page, expected(waits))).toEqual([]);
        expect(updatesPageProblems(page, expected({}))).toHaveLength(1);
    });

    it('WINDOWS-36: says an install was refused, what to do, and offers to try it again', () => {
        const page = seen({ kind: 'install-failed', version: '2.7.0' }, true);
        const failed = didNotInstall({ installed: '2.6.0', version: '2.7.0' });
        expect(updatesPageProblems(page, expected(failed))).toEqual([]);
        const waits = waitsForGame({ installed: '2.6.0', version: '2.7.0' });
        expect(updatesPageProblems(page, expected(waits))).toHaveLength(3);
    });

    it('says a version was put back, and offers to try it again', () => {
        const page = seen({ kind: 'put-back', version: '2.7.0' }, true);
        const back = expected({ says: PUT_BACK, warnings: [PUT_BACK], press: ['Try again'] });
        expect(updatesPageProblems(page, back)).toEqual([]);
        expect(updatesPageProblems(page, { ...back, warnings: [] })).toHaveLength(1);
    });

    it.each([
        [SWITCHES_DISAGREE, { pluginsOn: false }],
        [PLUGINS_SWITCH_UNREAD, { pluginsOn: null }],
        [UNREACHED, { error: UNREACHED }],
    ])('is wrong while the page warns: %s', (warning, shown) => {
        const page = seen({ kind: 'up-to-date' }, true, shown);
        expect(page?.warnings).toEqual([warning]);
        expect(updatesPageProblems(page, expected({})).join()).toContain(warning);
    });

    it('is wrong with no switch, whichever way it should be', () => {
        seen({ kind: 'up-to-date' }, false);
        document.querySelector('[role="switch"]')?.remove();
        const page = readUpdatesPage(document);
        expect(page?.on).toBeNull();
        for (const on of [true, false])
            expect(updatesPageProblems(page, expected({ on }))).toHaveLength(1);
    });

    it.each<[string, boolean, PluginView[]]>([
        ['All up to date.', true, [plugin('a', null)]],
        ['1 update needs your yes.', true, [plugin('a', null), plugin('b', ASKS)]],
        ['2 updates need your yes.', false, [plugin('a', ASKS), plugin('b', ASKS)]],
        ['1 update installs tomorrow.', true, [plugin('a', {})]],
        ['2 updates are available.', false, [plugin('a', {}), plugin('b', {})]],
    ])("knows the plugins' line from the PC's own list: %s", (line, on, list) => {
        const page = seen({ kind: 'up-to-date' }, on, { list });
        const plugins = pluginsSentences(list, on);
        expect(plugins).toEqual([line]);
        expect(updatesPageProblems(page, expected({ on, plugins }))).toEqual([]);
        expect(updatesPageProblems(page, expected({ on, plugins: ['Another.'] }))).toHaveLength(1);
    });

    it('is wrong of a page that says all is well while a plugin waits for a yes', () => {
        const page = seen({ kind: 'up-to-date' }, true);
        const plugins = pluginsSentences([plugin('a', ASKS)], true);
        expect(updatesPageProblems(page, expected({ plugins }))).toHaveLength(1);
    });

    it('is a problem when it is not there', () => {
        expect(updatesPageProblems(readUpdatesPage(document), expected({}))).toHaveLength(1);
    });
});

describe("WINDOWS-34: the plugins' line, look after look", () => {
    const upToDate = { on: true, installed: '2.6.0', says: 'Up to date.', notes: null, press: [] };
    const waiting = (count: number) =>
        Array.from({ length: count }, (_, at) => plugin(`plugin-${at}`, {}));
    const says = (count: number) => [`${count} updates install tomorrow.`];

    /** Looks at a page and a list that change as the test says, the clock moved by hand. */
    function looks() {
        const state: { page: string[] | null; list: PluginView[] | null; ms: number } = {
            page: says(2),
            list: waiting(2),
            ms: 0,
        };
        const page = {
            ...{ on: true, mabel: ['Mabel 2.6.0', 'Up to date.'], warnings: [] },
            ...{ notes: null, buttons: ['Check now'] },
        };
        const look = updatesPageLooks(
            {
                read: () => Promise.resolve({ ...page, plugins: state.page }),
                listPlugins: () => Promise.resolve(state.list && { plugins: state.list }),
                now: () => state.ms,
            },
            upToDate,
        );
        return { state, look };
    }

    it('waits for a page whose list grew between its read and the look at the list', async () => {
        const { state, look } = looks();
        state.list = waiting(3);
        expect(await look()).toMatchObject({ fails: null, problems: [expect.any(String)] });
        /* one more found each time the page has caught up, for longer than a wrong line may stand */
        for (let count = 4; count < 9; count += 1) {
            state.ms += IDLE_POLL_MS;
            state.page = says(count - 1);
            state.list = waiting(count);
            expect((await look()).fails).toBeNull();
        }
        state.page = says(8);
        expect(await look()).toMatchObject({ fails: null, problems: [] });
    });

    it('fails on a page that stays wrong while the list stands, and names both', async () => {
        const { state, look } = looks();
        state.list = waiting(3);
        await look();
        state.ms = PLUGINS_WRONG_MS;
        expect((await look()).fails).toBeNull();
        state.ms += 1;
        const { fails, problems } = await look();
        expect(fails).toBe('the line of the plugins stays wrong');
        expect(problems.join()).toContain('3 updates install tomorrow.');
        expect(problems.join()).toContain('2 updates install tomorrow.');
    });

    it('gives the page its time again once Mabel answers after a stop, and passes nothing unread', async () => {
        const { state, look } = looks();
        state.list = waiting(3);
        await look();
        state.ms = PLUGINS_WRONG_MS + 1;
        state.list = null;
        state.page = null;
        expect(await look()).toMatchObject({ fails: null, problems: [expect.any(String)] });
        state.list = waiting(3);
        state.page = says(2);
        expect((await look()).fails).toBeNull();
        state.ms += PLUGINS_WRONG_MS + 1;
        expect((await look()).fails).not.toBeNull();
    });

    it('fails on a line that never comes, however the list changes', async () => {
        const { state, look } = looks();
        state.page = null;
        expect((await look()).fails).toBeNull();
        state.ms = 10_001;
        state.list = waiting(3);
        expect((await look()).fails).toBe('the line of the plugins never came');
    });

    it('leaves an open page room for a slow answer before its next read', () => {
        expect(PLUGINS_WRONG_MS).toBeGreaterThanOrEqual(2 * IDLE_POLL_MS);
    });
});

it("WINDOWS-31: the run looks for the words a plugin's own page has for no updates", () => {
    const plain = pluginView();
    const { installed } = plain;
    guardNotNull(installed, 'the made-up plugin is an installed one');
    expect(stateOf({ ...plain, installed: { ...installed, updates: false } }).word).toBe(
        NO_UPDATES,
    );
});
