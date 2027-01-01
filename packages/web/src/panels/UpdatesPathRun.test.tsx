import { describe, expect, it } from 'vitest';
import type { UpdatesResponse, UpdateStatus } from '@mabelguide/sdk';
import {
    NO_UPDATES,
    readUpdatesPage,
    updatesPageProblems,
    type UpdatesPageExpected,
} from '../../../../tools/windows-path-updates-page.mjs';
import { stateOf } from '../settings/plugin-state.js';
import { pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { UpdatesSection } from './UpdatesSection.js';

/*
 * What the run on a real Windows reads of Settings → Updates (docs/specs/windows.md, WINDOWS-34), here
 * on the page's own markup: a word, a button or a class that changes fails here first.
 */

const NOTES = 'A test build.';
const PLUGINS = { lastCheckAt: null, lastSuccessAt: null, failure: null };
const PUT_BACK =
    "Mabel 2.7.0 didn't start, so Mabel 2.6.0 was put back. It won't install by itself again.";

function seen(status: UpdateStatus, on: boolean, installedNotes?: string) {
    const data: UpdatesResponse = {
        updater: true,
        installed: '2.6.0',
        on,
        lastCheckAt: null,
        status,
        staged: null,
        plugins: { ...PLUGINS, on },
        ...(installedNotes !== undefined && { installedNotes }),
    };
    render(
        <UpdatesSection data={data} error={null} act={() => {}} mayChange plugins={undefined} />,
        { attached: true },
    );
    return readUpdatesPage(document);
}

const expected = (over: Partial<UpdatesPageExpected>): UpdatesPageExpected => ({
    on: true,
    installed: '2.6.0',
    says: 'Up to date.',
    notes: null,
    press: [],
    ...over,
});

describe('WINDOWS-34: Settings → Updates as the Windows run reads it', () => {
    it('with the switch on has nothing to press, and says what is new in the version that runs', () => {
        const page = seen({ kind: 'up-to-date' }, true, NOTES);
        const notes = { version: '2.6.0', items: [NOTES] };
        expect(updatesPageProblems(page, expected({ notes }))).toEqual([]);
        expect(updatesPageProblems(page, expected({}))).toHaveLength(1);
        expect(updatesPageProblems(page, expected({ notes, on: false }))).toHaveLength(1);
    });

    it('with the switch off names the version found, what is new in it, and Install', () => {
        const page = seen({ kind: 'available', version: '2.7.0', notes: NOTES }, false);
        const found = expected({
            on: false,
            says: 'Mabel 2.7.0 is available.',
            notes: { version: '2.7.0', items: [NOTES] },
            press: ['Install'],
        });
        expect(updatesPageProblems(page, found)).toEqual([]);
        expect(updatesPageProblems(page, { ...found, press: [] })).toHaveLength(1);
        expect(updatesPageProblems(page, { ...found, says: 'Up to date.' })).toHaveLength(1);
    });

    it('says a version was put back, and offers to try it again', () => {
        const page = seen({ kind: 'put-back', version: '2.7.0' }, true);
        const back = expected({ says: PUT_BACK, press: ['Try again'] });
        expect(updatesPageProblems(page, back)).toEqual([]);
    });

    it('is a problem when it is not there', () => {
        expect(updatesPageProblems(readUpdatesPage(document), expected({}))).toHaveLength(1);
    });
});

it("WINDOWS-31: the run looks for the words a plugin's own page has for no updates", () => {
    const plain = pluginView();
    const installed = plain.installed;
    expect(installed).not.toBeNull();
    if (installed === null) return;
    expect(stateOf({ ...plain, installed: { ...installed, updates: false } }).word).toBe(
        NO_UPDATES,
    );
});
