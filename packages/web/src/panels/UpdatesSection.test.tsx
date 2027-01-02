import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
    InstalledInfo,
    LinuxOutcome,
    LinuxRequest,
    PluginUpdatesPart,
    PluginView,
    UpdatesResponse,
    UpdateStatus,
} from '@mabelguide/sdk';
import { UPDATE_REFUSALS } from '@mabelguide/sdk';
import { render } from '../testing/render.js';
import { renderHook } from '../testing/renderHook.js';
import { heldPc } from '../testing/heldPc.js';
import { REFUSAL_WORDS, updateBadge } from '../connection/updates.js';
import { mabelPart } from '../connection/updates-mabel.js';
import { parseNotes, plainText } from '../../../../tools/release-notes.mjs';
import { UNPAIRED_NOTE } from './pairing-notes.js';
import {
    PLUGINS_SWITCH_UNREAD,
    SWITCHES_DISAGREE,
    UNREACHED,
    UPDATES_HOLD_MS,
    UPDATES_IDLE_POLL_MS,
    UPDATES_POLL_MS,
    UpdatesSection,
    useUpdates,
    type UpdateAction,
} from './UpdatesSection.js';

type Running = Extract<UpdatesResponse, { updater: true }>;
const PLUGINS: PluginUpdatesPart = {
    on: true,
    lastCheckAt: null,
    lastSuccessAt: null,
    failure: null,
};
const CHECKED_AT = Date.UTC(2026, 11, 30, 9, 41);
const NOTES =
    '- Fixes the Map opening on the wrong floor.\n- Pairing a second phone no longer asks twice.';

const mabel = (status: UpdateStatus, over: Partial<Running> = {}): Running => ({
    updater: true,
    installed: '2.6.0',
    on: true,
    lastCheckAt: null,
    status,
    staged: null,
    /* the one switch sets both (UPDATES-36) */
    plugins: { ...PLUGINS, on: over.on ?? true },
    ...over,
});
const linux = (
    outcome: LinuxOutcome | null,
    request: LinuxRequest = { kind: 'none' },
    over: Partial<Running> = {},
    status: UpdateStatus = { kind: 'up-to-date' },
): Running =>
    mabel(status, {
        ...over,
        linux: {
            result:
                outcome === null
                    ? null
                    : { format: 1, at: CHECKED_AT, asked: 'idle', installed: '2.6.0', outcome },
            request,
        },
    });
const found = (version = '2.7.0', notes = NOTES): UpdateStatus => ({
    kind: 'available',
    version,
    notes,
});

const info = (over: Partial<InstalledInfo> = {}): InstalledInfo => ({
    url: 'https://example.test/m.json',
    updates: true,
    autoUpdate: true,
    update: null,
    checkError: null,
    index: null,
    ...over,
});
const plugin = (id: string, name: string, installed: InstalledInfo): PluginView => ({
    id,
    name,
    version: '1.2.0',
    untested: false,
    updateNotices: [],
    installed,
    notices: false,
    author: 'Author name',
    credits: [],
    features: { live: { available: true, on: true }, assets: { available: false, on: false } },
    mayRead: [],
    files: { lines: [], grants: [], accepted: true, problem: null },
    games: [],
});
const sha = 'a'.repeat(64);
const pending = (over = {}) => ({
    version: '1.3.0',
    sha256: sha,
    wants: [],
    automatic: true,
    shown: 'c'.repeat(64),
    waitingForGame: false,
    ...over,
});
const asks = [{ key: 'memory:x', label: 'Read X' }];

/* the PC's `/api/network` for the Linux line of a PC with no updater */
function stubNetwork(pcOs: 'windows' | 'other') {
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(JSON.stringify({ pcOs })))),
    );
}

function section(data: UpdatesResponse, plugins?: PluginView[], mayChange = true) {
    const acts: UpdateAction[] = [];
    const r = render(
        <UpdatesSection
            mayChange={mayChange}
            data={data}
            error={null}
            act={a => acts.push(a)}
            plugins={plugins}
        />,
    );
    return { ...r, acts };
}

const lines = (r: { container: HTMLElement }) =>
    [...r.container.querySelectorAll('.update-lines > p')].map(p => p.textContent);

afterEach(() => vi.unstubAllGlobals());

/* the notes: their button, and what stands under it, each with the element it is drawn as */
type Drawn = { container: HTMLElement };
const notesButton = (drawn: Drawn) =>
    drawn.container.querySelector<HTMLButtonElement>('.update-notes button') ?? undefined;
const drawnNotes = (drawn: Drawn) =>
    [...drawn.container.querySelectorAll('.unpaired-answer :is(p, h4, li)')].map(
        part => `${part.tagName} ${part.textContent}`,
    );

describe('UpdatesSection: the page', () => {
    it('UPDATES-40: one switch, Mabel whole, then Plugins, then Last checked, then Check now', () => {
        const s = section(
            mabel(
                { kind: 'up-to-date' },
                {
                    lastCheckAt: CHECKED_AT,
                    plugins: { ...PLUGINS, lastCheckAt: CHECKED_AT, lastSuccessAt: CHECKED_AT },
                },
            ),
            [],
        );
        const text = s.text();
        const order = [
            'Keep Mabel up to date',
            'Mabel 2.6.0',
            'Up to date.',
            'Plugins',
            'All up to date.',
            'Last checked',
            'Check now',
        ].map(word => text.indexOf(word));
        expect(order).not.toContain(-1);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        expect(s.container.querySelectorAll('[role="switch"]')).toHaveLength(1);
        expect(s.container.querySelectorAll('button:not([role="switch"])')).toHaveLength(1);
    });

    it('UPDATES-40: the switch sends the other state, Check now asks, a new install is on', () => {
        const off = section(mabel({ kind: 'up-to-date' }, { on: false }));
        expect(off.button(/Keep Mabel up to date/)?.getAttribute('aria-checked')).toBe('false');
        off.click(off.button(/Keep Mabel up to date/));
        off.click(off.button('Check now'));
        expect(off.acts).toEqual([
            { route: 'switch', body: { on: true } },
            { route: 'check', body: {} },
        ]);
        off.unmount();
        const on = section(mabel({ kind: 'up-to-date' }));
        expect(on.button(/Keep Mabel up to date/)?.getAttribute('aria-checked')).toBe('true');
    });

    it('UPDATES-40: not checked yet says so, with no Last checked and no Plugins heading', () => {
        const s = section(mabel({ kind: 'not-checked' }, { on: false }));
        expect(s.text()).toContain('Not checked yet.');
        expect(s.text()).not.toContain('Last checked');
        expect(s.text()).not.toContain('Plugins');
    });

    it('PAIRING-17: an unpaired device sees the page, a switch it cannot change, no button, and why', () => {
        const s = section(mabel({ kind: 'up-to-date' }), [], false);
        expect(s.text()).toContain('Up to date.');
        expect(s.text()).toContain(UNPAIRED_NOTE);
        expect(s.button(/Keep Mabel up to date/)?.disabled).toBe(true);
        expect(s.button('Check now')).toBeUndefined();
        expect(s.acts).toEqual([]);
    });

    it('UPDATES-07, UPDATES-20, UPDATES-40: with no key or an unreadable record only the reason and the plugins’ switch stay', () => {
        for (const [kind, said] of [
            ['no-key', 'Updates are off: this build has no update key.'],
            ['state-unreadable', "Updates are off: the update record can't be read"],
        ] as const) {
            const s = section(mabel({ kind }, { on: false, plugins: { ...PLUGINS, on: true } }));
            expect(s.text()).toContain(said);
            expect(s.button(/Keep Mabel up to date/)?.getAttribute('aria-checked')).toBe('true');
            expect(s.button('Install')).toBeUndefined();
            s.unmount();
        }
    });

    it('UPDATES-40: without an updater the page holds the plugins’ switch and Check now, and Linux adds the install line with Copy', async () => {
        stubNetwork('other');
        const data: UpdatesResponse = { updater: false, plugins: { ...PLUGINS, on: false } };
        const s = section(data);
        await act(async () => {
            await new Promise(done => setTimeout(done, 0));
        });
        expect(s.button(/Keep Mabel up to date/)?.getAttribute('aria-checked')).toBe('false');
        expect(s.button('Check now')).toBeDefined();
        expect(s.text()).toContain('Run the install line to update Mabel.');
        expect(s.button('Copy')).toBeDefined();
        expect(s.text()).not.toContain('Mabel 2.');
        s.unmount();
        stubNetwork('windows');
        const win = section(data);
        await act(async () => {
            await new Promise(done => setTimeout(done, 0));
        });
        expect(win.text()).not.toContain('install line');
    });

    it('UPDATES-40: a switch the PC cannot read is disabled, and the page says so', () => {
        const s = section({ updater: false, plugins: { ...PLUGINS, on: null } });
        expect(s.button(/Keep Mabel up to date/)?.disabled).toBe(true);
        expect(s.text()).toContain("Whether plugins update by themselves can't be read.");
    });

    it('UPDATES-40: with Mabel’s switch and the plugins’ not the same, or the plugins’ unreadable, the page says so in one line', () => {
        const disagree = section(
            mabel({ kind: 'up-to-date' }, { on: true, plugins: { ...PLUGINS, on: false } }),
        );
        expect(disagree.container.querySelector('.update-warning')?.textContent).toBe(
            SWITCHES_DISAGREE,
        );
        disagree.unmount();
        const unread = section(
            mabel({ kind: 'up-to-date' }, { on: true, plugins: { ...PLUGINS, on: null } }),
        );
        expect(unread.container.querySelector('.update-warning')?.textContent).toBe(
            PLUGINS_SWITCH_UNREAD,
        );
        unread.unmount();
        const same = section(
            mabel({ kind: 'up-to-date' }, { on: true, plugins: { ...PLUGINS, on: true } }),
        );
        expect(same.container.querySelector('.update-warning')).toBeNull();
    });

    it('UPDATES-19: notes show as text, a bullet mark is dropped, and no link or markup is made', () => {
        const evil = '<a href="https://evil.example">Click</a><img src=x onerror=alert(1)>';
        const s = section(
            mabel(found('2.7.0', `${evil}\n\n${evil}:\n- ${evil}\n* Second`), { on: false }),
        );
        s.click(notesButton(s));
        expect(s.container.querySelector('a, img')).toBeNull();
        expect(drawnNotes(s)).toEqual([`P ${evil}`, `H4 ${evil}`, `LI ${evil}`, 'LI Second']);
    });

    it('UPDATES-19: every refusal and failure has its own words, and says nothing was installed', () => {
        const said = new Set<string>();
        for (const reason of UPDATE_REFUSALS) {
            const [sentence] = mabelPart(mabel({ kind: 'refused', reason })).sentences;
            expect(sentence?.text).toContain(REFUSAL_WORDS[reason]);
            expect(sentence?.text).toMatch(/Nothing was installed\.$/);
            expect(sentence?.warn).toBe(true);
            said.add(sentence?.text ?? '');
        }
        expect(said.size).toBe(UPDATE_REFUSALS.length);
        expect(
            mabelPart(mabel({ kind: 'failed', reason: 'unreachable' })).sentences[0]?.text,
        ).toMatch(/couldn't reach GitHub/);
    });

    it('UPDATES-08: the badge wants the tester only for a state that does', () => {
        expect(updateBadge({ kind: 'up-to-date' })).toBeUndefined();
        expect(updateBadge({ kind: 'put-back', version: '2.5.0' })).toBe('Put back');
        expect(updateBadge({ kind: 'install-failed', version: '2.5.0' })).toBe('Failed');
    });

    it('UPDATES-08: a button greyed while a check runs keeps the quiet ink; only Install is drawn solid', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rules = [...css.matchAll(/([^{}]*\.updates-section[^{}]*)\{([^}]*)\}/g)];
        const greyed = rules.find(
            ([, sel]) => sel?.trim() === '.updates-section .tool-btn:disabled',
        );
        expect(greyed?.[2]).toMatch(/color:\s*var\(--muted\)/);
        const solid = rules.filter(
            ([, sel, body]) =>
                /opacity|filter|background/.test(body ?? '') && !/update-install/.test(sel ?? ''),
        );
        expect(solid).toEqual([]);
    });
});

describe('UpdatesSection: the switch on (UPDATES-41)', () => {
    /* every state where a new Mabel is found or waits: no notes, no Install */
    const states: [string, Running, string][] = [
        [
            'Windows: staged',
            mabel({ kind: 'ready', version: '2.7.0', notes: NOTES }),
            'Mabel 2.7.0 installs once you stop playing.',
        ],
        [
            'Windows: a staged build after a failed check',
            mabel(
                { kind: 'failed', reason: 'unreachable' },
                { staged: { version: '2.7.0', notes: NOTES } },
            ),
            'Mabel 2.7.0 installs once you stop playing.',
        ],
        [
            'Linux: after a game',
            linux(null, { kind: 'after-game', version: '2.7.0', since: 1 }, {}, found()),
            'Mabel 2.7.0 installs once you stop playing.',
        ],
        [
            'Linux: the updater says a game is read',
            linux({ kind: 'game-running', version: '2.7.0' }, { kind: 'none' }, {}, found()),
            'Mabel 2.7.0 installs once you stop playing.',
        ],
        [
            'Linux: Mabel could not say whether a game is read',
            linux({ kind: 'failed', reason: 'no-answer' }, { kind: 'none' }, {}, found()),
            'Mabel 2.7.0 installs once you stop playing.',
        ],
        [
            'Linux: working',
            linux(
                { kind: 'working', step: 'downloading', version: '2.7.0' },
                { kind: 'none' },
                {},
                found(),
            ),
            'Mabel 2.7.0 is installing. This page comes back by itself.',
        ],
        [
            'Linux: installing',
            linux(
                { kind: 'working', step: 'installing', version: '2.7.0' },
                { kind: 'waiting', since: 1 },
                {},
                found(),
            ),
            'Mabel 2.7.0 is installing. This page comes back by itself.',
        ],
        [
            'Linux: asked, not taken yet',
            linux(null, { kind: 'waiting', since: 1 }, {}, found()),
            'Asking the updater…',
        ],
    ];
    it('Windows: a version held back has the sentence, no notes, and Try again in place of Install', () => {
        const s = section(mabel(found()));
        expect(lines(s)).toContain('Mabel 2.7.0 is available.');
        expect(s.text()).not.toContain("What's new");
        expect(s.button('Install')).toBeUndefined();
        s.click(s.button('Try again'));
        expect(s.acts).toEqual([{ route: 'install', body: {} }]);
    });

    it.each(states)('%s: the sentence, no notes, no Install', (_name, data, sentence) => {
        const s = section(data);
        expect(lines(s)).toContain(sentence);
        expect(s.text()).not.toContain("What's new");
        expect(s.text()).not.toContain('Fixes the Map');
        expect(s.button('Install')).toBeUndefined();
        expect(s.button('Try again')).toBeUndefined();
        expect(s.button('Check now')).toBeDefined();
    });

    it('a Linux game-running word says one sentence, with no "It tries again later."', () => {
        const s = section(
            linux({ kind: 'failed', reason: 'no-answer' }, { kind: 'none' }, {}, found()),
        );
        expect(s.text()).not.toContain('tries again later');
    });
});

describe('UpdatesSection: Check now answers at once', () => {
    it.each([
        ['a failure', linux({ kind: 'failed', reason: 'unreachable' })],
        [
            'a put-back',
            linux({ kind: 'put-back', version: '2.7.0', why: 'failed' }, undefined, {}, found()),
        ],
    ])('with %s shown it says Checking… and greys the button on the press', (_name, data) => {
        const s = section(data);
        expect(s.text()).not.toContain('Checking…');
        expect(s.button('Check now')?.disabled).toBe(false);
        s.click(s.button('Check now'));
        expect(s.acts).toEqual([{ route: 'check', body: {} }]);
        expect(s.text()).toContain('Checking…');
        expect(s.button('Check now')?.disabled).toBe(true);
    });
});

describe('UpdatesSection: the switch off (UPDATES-42)', () => {
    it('Check now found one: available, what is new, Install, and Install asks', () => {
        const s = section(mabel(found(), { on: false }));
        expect(lines(s)).toContain('Mabel 2.7.0 is available.');
        s.click(notesButton(s));
        expect(s.text()).toContain('Fixes the Map opening on the wrong floor.');
        expect(s.text()).toContain('Pairing a second phone no longer asks twice.');
        s.click(s.button('Install'));
        expect(s.acts).toEqual([{ route: 'install', body: {} }]);
    });

    it('empty notes leave What’s new out, and Install stays', () => {
        const s = section(mabel(found('2.7.0', '  \n'), { on: false }));
        expect(s.text()).not.toContain("What's new");
        expect(s.button('Install')).toBeDefined();
    });

    it('Linux pressed, asked and not taken yet: the sentence above, a greyed Install, "Asking the updater…" beside it', () => {
        const s = section(linux(null, { kind: 'waiting', since: 1 }, { on: false }, found()));
        expect(lines(s)).toContain('Mabel 2.7.0 is available.');
        expect(s.button('Install')?.disabled).toBe(true);
        expect(s.text()).toContain('Asking the updater…');
        expect(s.text()).toContain("What's new in 2.7.0");
    });

    it('Linux working: the sentence says it, Install is greyed, and nothing beside it says "Downloading…"', () => {
        const s = section(
            linux(
                { kind: 'working', step: 'downloading', version: '2.7.0' },
                { kind: 'none' },
                { on: false },
                found(),
            ),
        );
        expect(lines(s)).toContain('Mabel 2.7.0 is installing. This page comes back by itself.');
        expect(s.button('Install')?.disabled).toBe(true);
        expect(s.text()).not.toContain('Downloading');
        expect(s.button('Check now')?.disabled).toBe(true);
    });

    it('LINUXINSTALL-71: the switch went off while it was fetched: just "is available." and Install, no sentence of its own', () => {
        const s = section(
            linux({ kind: 'switched-off', version: '2.7.0' }, { kind: 'none' }, { on: false }),
        );
        expect(lines(s)).toEqual(['Mabel 2.6.0', 'Mabel 2.7.0 is available.']);
        expect(s.button('Install')).toBeDefined();
        s.unmount();
        /* turned on again it says nothing of it */
        const on = section(
            linux({ kind: 'switched-off', version: '2.7.0' }, { kind: 'none' }, { on: true }),
        );
        expect(lines(on)).toEqual(['Mabel 2.6.0', 'Up to date.']);
    });

    it('Windows: a build staged by Install says it installs once you stop playing, with its notes', () => {
        const s = section(mabel({ kind: 'ready', version: '2.7.0', notes: NOTES }, { on: false }));
        expect(lines(s)).toContain('Mabel 2.7.0 is ready. It installs once you stop playing.');
        expect(s.text()).toContain("What's new in 2.7.0");
        expect(s.button('Install')).toBeUndefined();
    });

    it('UPDATES-23: after the switch went off with a build staged, says plainly it was discarded', () => {
        const s = section(mabel({ kind: 'discarded', version: '2.5.0' }, { on: false }));
        expect(s.text()).toContain(
            'Updates are off, so the downloaded Mabel 2.5.0 was discarded. Nothing will install.',
        );
        expect(s.container.querySelector('.update-warning')).toBeNull();
    });

    it('UPDATES-14: a plugin asking for more in a Mabel release is listed; the yes names the checked release', () => {
        const status: UpdateStatus = {
            kind: 'needs-yes',
            version: '2.5.0',
            notes: NOTES,
            manifestSha256: sha,
            plugins: [
                { id: 'ps1', name: 'PlayStation', wants: ['read files in its own folder'] },
                { id: 'new', name: 'Newcomer', wants: [] },
            ],
        };
        const s = section(mabel(status, { on: false }));
        expect(s.text()).toContain('Mabel 2.5.0 needs your yes');
        expect(s.text()).toContain('read files in its own folder');
        expect(s.text()).toContain('NewcomerA new plugin');
        s.click(s.button('Allow and install'));
        expect(s.acts).toEqual([{ route: 'accept', body: { manifestSha256: sha } }]);
    });
});

describe('UpdatesSection: a version that did not install (UPDATES-43, UPDATES-26)', () => {
    const tries: [string, Running, string][] = [
        [
            'Windows: handed over, still the old one',
            mabel({ kind: 'install-failed', version: '2.7.0' }),
            "Mabel 2.7.0 didn't install. You still have 2.6.0.",
        ],
        [
            'Windows: put back',
            mabel({ kind: 'put-back', version: '2.7.0' }, { on: false }),
            "Mabel 2.7.0 didn't start, so Mabel 2.6.0 was put back. It won't install by itself again.",
        ],
        [
            'Linux: put back, it failed',
            linux({ kind: 'put-back', version: '2.7.0', why: 'failed' }),
            "Mabel 2.7.0 didn't install. You still have 2.6.0.",
        ],
        [
            'Linux: put back, interrupted',
            linux({ kind: 'put-back', version: '2.7.0', why: 'interrupted' }),
            "Mabel 2.7.0 didn't finish installing. You still have 2.6.0.",
        ],
        [
            'Linux: put back, it ended each time it started',
            linux({ kind: 'put-back', version: '2.7.0', why: 'crashed' }),
            "Mabel 2.7.0 didn't start, so Mabel 2.6.0 was put back. It won't install by itself again.",
        ],
        [
            'Linux: put back, it ran and did not answer',
            linux({ kind: 'put-back', version: '2.7.0', why: 'no-answer' }),
            "Mabel 2.7.0 started but didn't answer in time, so Mabel 2.6.0 was put back. It won't install by itself again.",
        ],
        [
            'Linux: the old one is back and silent (code 14), switch on or off',
            linux({ kind: 'failed', reason: 'silent' }),
            "Mabel didn't answer after the update, so the old one was put back. It won't install by itself again.",
        ],
        [
            'Linux: held',
            linux({ kind: 'held', version: '2.7.0' }),
            "Mabel 2.7.0 didn't start, so Mabel 2.6.0 was put back. It won't install by itself again.",
        ],
        [
            'Linux: not picked up in 30 s',
            linux(null, { kind: 'not-picked-up', since: 1 }, {}, found()),
            "The updater didn't start.",
        ],
    ];
    it.each(tries)(
        '%s: in the warning colour, the sentence and Try again (no version in the button)',
        (_name, data, sentence) => {
            for (const on of [true, false]) {
                const s = section({ ...data, on });
                expect(s.container.querySelector('.update-warning')?.textContent).toBe(sentence);
                s.click(s.button('Try again'));
                expect(s.acts).toEqual([{ route: 'install', body: {} }]);
                expect(s.button('Install')).toBeUndefined();
                s.unmount();
            }
        },
    );

    it.each(['put-back', 'install-failed'] as const)(
        'UPDATES-26, 43: a check that could not finish has its own line under "%s", and Try again stays',
        kind => {
            for (const on of [true, false]) {
                const s = section(
                    mabel({ kind, version: '2.7.0' }, { on, checkFailed: 'unreachable' }),
                );
                const warnings = [...s.container.querySelectorAll('.update-warning')];
                const [first, second, ...rest] = warnings.map(line => line.textContent);
                expect(first).toContain('Mabel 2.7.0 didn');
                expect(second).toMatch(
                    on
                        ? /GitHub\. It tries again later\.$/
                        : /GitHub\. Press Check now to try again\.$/,
                );
                expect(rest).toEqual([]);
                expect(s.button('Try again')).toBeDefined();
                s.unmount();
            }
        },
    );

    it('LINUXINSTALL-71: a failed or refused word is forgotten after a later check, or for another version, and Install is back', () => {
        const words: LinuxOutcome[] = [
            { kind: 'failed', reason: 'unreachable' },
            { kind: 'refused', reason: 'zip-mismatch' },
        ];
        for (const word of words) {
            const later = section(
                linux(word, { kind: 'none' }, { on: false, lastCheckAt: CHECKED_AT + 1 }, found()),
            );
            expect(lines(later)).toContain('Mabel 2.7.0 is available.');
            expect(later.container.querySelector('.update-warning')).toBeNull();
            later.click(later.button('Install'));
            expect(later.acts).toEqual([{ route: 'install', body: {} }]);
            later.unmount();
            /* not after it: the word is still the newest thing said */
            const same = section(
                linux(word, { kind: 'none' }, { on: false, lastCheckAt: CHECKED_AT }, found()),
            );
            expect(same.container.querySelector('.update-warning')).not.toBeNull();
            same.unmount();
            /* put in by hand: what runs is not what made the word, so Up to date shows */
            const byHand = section({
                ...linux(null),
                linux: {
                    request: { kind: 'none' },
                    result: {
                        format: 1,
                        at: CHECKED_AT,
                        asked: 'idle',
                        installed: '2.5.0',
                        outcome: word,
                    },
                },
            });
            expect(lines(byHand)).toEqual(['Mabel 2.6.0', 'Up to date.']);
            byHand.unmount();
        }
    });

    it('LINUXINSTALL-71: a failed install has Try again while a version is found, and not otherwise', () => {
        for (const on of [true, false]) {
            const withVersion = section(
                linux({ kind: 'failed', reason: 'disk' }, { kind: 'none' }, { on }, found()),
            );
            expect(withVersion.button('Try again')).toBeDefined();
            withVersion.unmount();
            const without = section(
                linux({ kind: 'failed', reason: 'disk' }, { kind: 'none' }, { on }),
            );
            expect(without.button('Try again')).toBeUndefined();
            without.unmount();
        }
    });

    it('UPDATES-43: on Linux a version that did not go in stays said after later checks, until a newer one is found', () => {
        const ways = ['failed', 'interrupted', 'crashed', 'no-answer'] as const;
        const later = { lastCheckAt: CHECKED_AT + 1 };
        const finds: UpdateStatus[] = [
            found('2.7.0'),
            { kind: 'up-to-date' },
            { kind: 'failed', reason: 'unreachable' },
        ];
        for (const why of ways)
            for (const on of [true, false]) {
                const word: LinuxOutcome = { kind: 'put-back', version: '2.7.0', why };
                const first = section(linux(word, { kind: 'none' }, { on }));
                const said = first.container.querySelector('.update-warning')?.textContent;
                expect(said).toContain('Mabel 2.7.0');
                first.unmount();
                for (const status of finds) {
                    const s = section(linux(word, { kind: 'none' }, { ...later, on }, status));
                    expect(s.container.querySelector('.update-warning')?.textContent).toBe(said);
                    expect(s.button('Try again')).toBeDefined();
                    s.unmount();
                }
                const newer = section(
                    linux(word, { kind: 'none' }, { ...later, on }, found('2.7.1')),
                );
                expect(lines(newer)).toContain('Mabel 2.7.1 is available.');
                expect(newer.container.querySelector('.update-warning')).toBeNull();
                newer.unmount();
            }
    });

    it('LINUXINSTALL-71: code 14 never says it installs once you stop playing, and a later check does not undo it', () => {
        for (const on of [true, false]) {
            const s = section(
                linux(
                    { kind: 'failed', reason: 'silent' },
                    { kind: 'none' },
                    { on, lastCheckAt: CHECKED_AT + 1 },
                    found(),
                ),
            );
            expect(s.text()).not.toContain('installs once you stop playing');
            expect(s.container.querySelector('.update-warning')?.textContent).toContain(
                "It won't install by itself again.",
            );
            s.unmount();
        }
    });

    it('Linux: half installed says to run the install line again, with Copy and no Try again', () => {
        const s = section(linux({ kind: 'half-installed', version: '2.7.0' }));
        expect(s.container.querySelector('.update-warning')?.textContent).toBe(
            'Mabel 2.7.0 only installed in part. Run the install line again to repair it.',
        );
        expect(s.button('Copy')).toBeDefined();
        expect(s.button('Try again')).toBeUndefined();
    });

    it('UPDATES-26: with no version to name (the switch turned off) there is the sentence and no Try again', () => {
        const s = section(mabel({ kind: 'put-back', version: null }, { on: false }));
        expect(s.container.querySelector('.update-warning')?.textContent).toBe(
            "An update didn't start, so Mabel 2.6.0 was put back. Updates were turned off so it doesn't install again.",
        );
        expect(s.button('Try again')).toBeUndefined();
    });

    it('a newer version found replaces the sentence about an older one, and an installed one does not come back', () => {
        const newer = section(
            linux(
                { kind: 'held', version: '2.7.0' },
                { kind: 'none' },
                { on: false },
                found('2.8.0'),
            ),
        );
        expect(lines(newer)).toContain('Mabel 2.8.0 is available.');
        expect(newer.text()).not.toContain('put back');
        newer.unmount();
        const done = section(linux({ kind: 'held', version: '2.6.0' }));
        expect(lines(done)).toEqual(['Mabel 2.6.0', 'Up to date.']);
    });

    it('Linux refused, failed and off: one sentence each, and only the Linux words', () => {
        const refused = section(linux({ kind: 'refused', reason: 'zip-mismatch' }));
        expect(refused.text()).toContain('Update refused: the download isn');
        const busy = section(linux({ kind: 'failed', reason: 'busy' }));
        expect(busy.text()).toContain('Another install of Mabel is running.');
        const off = section(linux({ kind: 'off', reason: 'not-a-release' }));
        expect(off.text()).toContain("This Mabel can't update itself.");
    });

    it('UPDATES-47: no sentence says "PC", and Linux says nothing of update\\state.json or a window', () => {
        const everything: Running[] = [
            ...tries.map(([, data]) => data),
            mabel({ kind: 'failed', reason: 'disk' }),
            mabel({ kind: 'failed', reason: 'internal' }, { linux: undefined }),
            linux({ kind: 'failed', reason: 'internal' }),
            linux({ kind: 'failed', reason: 'disk' }),
            linux({ kind: 'half-installed', version: '2.7.0' }),
            mabel(
                { kind: 'state-unreadable' },
                { linux: { result: null, request: { kind: 'none' } } },
            ),
            ...UPDATE_REFUSALS.map(reason => mabel({ kind: 'refused', reason })),
        ];
        const said = (data: Running) => mabelPart(data).sentences.map(sentence => sentence.text);
        expect(everything.flatMap(said).filter(text => /\bPC\b/.test(text))).toEqual([]);
        const onLinux = everything.filter(data => data.linux !== undefined);
        expect(onLinux.flatMap(said).filter(text => /state\.json|window/.test(text))).toEqual([]);
        expect(mabelPart(mabel({ kind: 'state-unreadable' })).sentences[0]?.text).toContain(
            'update\\state.json',
        );
        expect(
            mabelPart(mabel({ kind: 'failed', reason: 'internal' })).sentences[0]?.text,
        ).toContain('Its window says why');
    });
});

describe('UpdatesSection: after an update (UPDATES-44)', () => {
    it('shows What’s new in the version that runs, with the switch on or off', () => {
        for (const on of [true, false]) {
            const s = section(
                mabel({ kind: 'up-to-date' }, { installed: '2.7.0', on, installedNotes: NOTES }),
            );
            expect(lines(s).slice(0, 2)).toEqual(['Mabel 2.7.0', 'Up to date.']);
            expect(notesButton(s)?.textContent).toBe("What's new in 2.7.0");
            expect(s.text()).not.toContain('It was');
            s.unmount();
        }
    });

    /* what a tag's message is made by (tools/release-page.mjs tag-message), from a release's own notes */
    const RELEASED = plainText(parseNotes(fs.readFileSync('release-notes/2.7.0.md', 'utf8')));
    it.each([
        [
            'after an update',
            mabel({ kind: 'up-to-date' }, { installed: '2.7.0', installedNotes: RELEASED }),
        ],
        ['one available, the switch off', mabel(found('2.7.0', RELEASED), { on: false })],
    ])(
        'UPDATES-42, UPDATES-44: the notes are shut until their button is pressed, %s, and shut again by it',
        (_when, data) => {
            const s = section(data);
            const button = notesButton(s);
            expect(button?.getAttribute('aria-expanded')).toBe('false');
            expect(drawnNotes(s)).toEqual([]);
            expect(s.text()).not.toContain('Do this first');
            s.click(button);
            expect(button?.getAttribute('aria-expanded')).toBe('true');
            const opened = s.container.querySelector('.unpaired-answer');
            expect(opened?.id).toBe(button?.getAttribute('aria-controls'));
            const drawn = drawnNotes(s);
            expect(drawn[0]).toBe('P Mabel and its plugins keep themselves up to date.');
            expect(drawn[1]).toMatch(/^P Do this first: /);
            /* every line of the message, in its order, each once; an area's name without its colon */
            const message = RELEASED.split('\n').filter(line => line !== '');
            expect(drawn.slice(2)).toEqual(
                message
                    .slice(2)
                    .map(line =>
                        line.startsWith('- ') ? `LI ${line.slice(2)}` : `H4 ${line.slice(0, -1)}`,
                    ),
            );
            expect(drawn.filter(line => line.startsWith('H4')).length).toBeGreaterThan(5);
            s.click(button);
            expect(drawnNotes(s)).toEqual([]);
            expect(s.acts).toEqual([]);
        },
    );

    it('UPDATES-44: a text of another form is shown line by line, and none is dropped', () => {
        const text = 'Same.\r\nSame.\n  :\n- \n-dash\nA: b\n- one\nAfter\n- two';
        const s = section(mabel({ kind: 'up-to-date' }, { installedNotes: text }));
        s.click(notesButton(s));
        expect(drawnNotes(s)).toEqual([
            'P Same.',
            'P Same.',
            'P :',
            'P -',
            'P -dash',
            'P A: b',
            'LI one',
            'P After',
            'LI two',
        ]);
    });

    it('UPDATES-44: stay open while the page asks the PC again, and a newer version starts shut', () => {
        const at = (installed: string) => (
            <UpdatesSection
                mayChange
                data={mabel({ kind: 'up-to-date' }, { installed, installedNotes: NOTES })}
                error={null}
                act={() => undefined}
                plugins={[]}
            />
        );
        const r = render(at('2.7.0'));
        r.click(notesButton(r));
        r.rerender(at('2.7.0'));
        expect(drawnNotes(r)).toHaveLength(2);
        r.rerender(at('2.8.0'));
        expect(drawnNotes(r)).toEqual([]);
    });

    const OTHER = '- Something only 2.8.0 has.';
    const showing = (data: UpdatesResponse) => (
        <UpdatesSection mayChange data={data} error={null} act={() => undefined} plugins={[]} />
    );

    it.each([
        ['a check that failed (Windows)', mabel({ kind: 'failed', reason: 'unreachable' })],
        ['a check that failed (Linux)', linux({ kind: 'failed', reason: 'unreachable' })],
    ])('UPDATES-44: What’s new stays open, with the same notes, under %s', (_when, later) => {
        const at = (data: Running) => showing({ ...data, installedNotes: NOTES });
        const r = render(at(mabel({ kind: 'up-to-date' })));
        r.click(notesButton(r));
        expect(drawnNotes(r)).toHaveLength(2);
        r.rerender(at(later));
        expect(notesButton(r)?.getAttribute('aria-expanded')).toBe('true');
        expect(drawnNotes(r)).toHaveLength(2);
        /* and when the answer is in, still open: the same version's notes */
        r.rerender(at(mabel({ kind: 'up-to-date' })));
        expect(drawnNotes(r)).toHaveLength(2);
    });

    it('UPDATES-44: Check now does not swap the notes of the version found for those of the one that runs', () => {
        const found28 = (status: UpdateStatus) =>
            showing(mabel(status, { on: false, installed: '2.7.0', installedNotes: NOTES }));
        const r = render(found28(found('2.8.0', OTHER)));
        r.click(notesButton(r));
        expect(notesButton(r)?.textContent).toBe("What's new in 2.8.0");
        r.rerender(found28({ kind: 'checking' }));
        expect(notesButton(r)?.textContent).toBe("What's new in 2.8.0");
        expect(notesButton(r)?.getAttribute('aria-expanded')).toBe('true');
        expect(drawnNotes(r)).toEqual(['LI Something only 2.8.0 has.']);
        r.rerender(found28(found('2.8.0', OTHER)));
        expect(notesButton(r)?.getAttribute('aria-expanded')).toBe('true');
        /* the answer is that the version is no longer there: what runs is said */
        r.rerender(found28({ kind: 'up-to-date' }));
        expect(notesButton(r)?.textContent).toBe("What's new in 2.7.0");
    });

    it('Linux: the updater’s "installed" for the version that runs is "Up to date." with its notes', () => {
        const s = section(
            linux(
                { kind: 'installed', version: '2.7.0', from: '2.6.0' },
                { kind: 'none' },
                { installed: '2.7.0', installedNotes: NOTES },
            ),
        );
        expect(lines(s)).toContain('Up to date.');
        expect(s.text()).toContain("What's new in 2.7.0");
    });

    it('leaves it out when the notes are empty or not known', () => {
        expect(section(mabel({ kind: 'up-to-date' }, { installedNotes: '' })).text()).not.toContain(
            "What's new",
        );
        expect(section(mabel({ kind: 'up-to-date' })).text()).not.toContain("What's new");
    });
});

describe('UpdatesSection: Plugins (UPDATES-45)', () => {
    const checked = { ...PLUGINS, lastCheckAt: CHECKED_AT, lastSuccessAt: CHECKED_AT };
    const data = (over: Partial<PluginUpdatesPart> = {}) =>
        mabel(
            { kind: 'up-to-date' },
            { lastCheckAt: CHECKED_AT, plugins: { ...checked, ...over } },
        );
    const pluginLines = (r: { container: HTMLElement }) =>
        [...r.container.querySelectorAll('.update-lines > p')]
            .map(p => p.textContent)
            .filter(t => !/^(Mabel|Up to date|Last checked)/.test(t ?? ''));

    it('all up to date, or nothing checked and no heading', () => {
        const ok = section(data(), [plugin('a', 'First plugin', info())]);
        expect(ok.text()).toContain('Plugins');
        expect(pluginLines(ok)).toEqual(['All up to date.']);
        ok.unmount();
        const none = section(mabel({ kind: 'up-to-date' }), [plugin('a', 'First plugin', info())]);
        expect(none.text()).not.toContain('Plugins');
    });

    it('UPDATES-48: until the plugin list has arrived, or when it cannot be read, nothing is said of the plugins', () => {
        const late = section(data(), undefined);
        expect(late.text()).not.toContain('All up to date.');
        expect(late.text()).not.toContain('Plugins');
        late.unmount();
        const arrived = section(data(), [plugin('a', 'First plugin', info({ update: pending() }))]);
        expect(pluginLines(arrived)).toEqual(['1 update installs tomorrow.']);
        arrived.unmount();
        const empty = section(data(), []);
        expect(pluginLines(empty)).toEqual(['All up to date.']);
    });

    it('updates waiting install tomorrow, and a row only for what needs the player', () => {
        const s = section(data(), [
            plugin('a', 'First plugin', info({ update: pending() })),
            plugin('b', 'Second plugin', info({ update: pending() })),
        ]);
        expect(pluginLines(s)).toEqual(['2 updates install tomorrow.']);
        expect(s.container.querySelectorAll('.plugin-row')).toHaveLength(0);
        expect(s.button('Update')).toBeUndefined();
    });

    it('with the switch off they are only available, and while a game runs they wait for it', () => {
        const off = section({ ...data(), on: false, plugins: { ...checked, on: false } }, [
            plugin('a', 'First plugin', info({ update: pending() })),
        ]);
        expect(pluginLines(off)).toEqual(['1 update is available.']);
        off.unmount();
        const game = section(data(), [
            plugin('a', 'First plugin', info({ update: pending({ waitingForGame: true }) })),
        ]);
        expect(pluginLines(game)).toEqual(['1 update installs once you stop playing.']);
    });

    it('one that needs a yes has its row, Needs your yes, that opens its page', () => {
        const s = section(data(), [
            plugin(
                'a',
                'First plugin',
                info({ update: pending({ wants: asks, automatic: false }) }),
            ),
        ]);
        expect(pluginLines(s)).toEqual(['1 update needs your yes.']);
        const row = s.container.querySelector<HTMLAnchorElement>('.plugin-row');
        expect(row?.textContent).toContain('First plugin');
        expect(row?.textContent).toContain('Needs your yes');
        expect(row?.getAttribute('href')).toBe('#settings/plugins/a');
    });

    it('a plugin that could not be checked: the count in the warning colour and its row, Not checked', () => {
        const s = section(data({ failure: 'unreachable' }), [
            plugin('a', 'First plugin', info()),
            plugin(
                'b',
                'Second plugin',
                info({ checkError: "Mabel couldn't reach the plugin's page." }),
            ),
        ]);
        expect(s.container.querySelector('.update-warning')?.textContent).toBe(
            "1 plugin couldn't be checked.",
        );
        expect(s.container.querySelector('.plugin-row')?.textContent).toContain('Not checked');
    });

    it('a failed check no plugin carries says the PC’s sentence for it, never a plugin’s text', () => {
        const s = section(data({ failure: 'wrong-plugin' }), []);
        expect(s.container.querySelector('.update-warning')?.textContent).toBe(
            'The page no longer holds this plugin.',
        );
    });
});

describe('useUpdates (UPDATES-46)', () => {
    const answer = (status: UpdateStatus, over: Partial<Running> = {}): UpdatesResponse =>
        mabel(status, over);
    const PC = 'GET /api/updates';

    it('asks again while a check runs, stops when it ends, and a change posted is what it shows', async () => {
        vi.useFakeTimers({
            toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
        });
        try {
            const pc = heldPc();
            const h = renderHook(() => useUpdates());
            await pc.last(PC).answer(answer({ kind: 'checking' }));
            expect(h.result.current.data).toMatchObject({ status: { kind: 'checking' } });
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_POLL_MS);
            });
            await pc.last(PC).answer(answer({ kind: 'up-to-date' }));
            expect(h.result.current.data).toMatchObject({ status: { kind: 'up-to-date' } });
            const count = pc.count(PC);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(10_000);
            });
            expect(pc.count(PC)).toBe(count);
            act(() => h.result.current.act({ route: 'switch', body: { on: false } }));
            expect(pc.last('POST /api/updates/switch').body).toBe('{"on":false}');
            await pc
                .last('POST /api/updates/switch')
                .answer(answer({ kind: 'up-to-date' }, { on: false }));
            expect(h.result.current.data).toMatchObject({ on: false });
            h.unmount();
        } finally {
            vi.useRealTimers();
        }
    });

    it('asks again while an update installs on Linux, so the page comes back by itself', async () => {
        vi.useFakeTimers({
            toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
        });
        try {
            const pc = heldPc();
            const h = renderHook(() => useUpdates());
            await pc
                .last(PC)
                .answer(
                    linux(
                        { kind: 'working', step: 'installing', version: '2.7.0' },
                        { kind: 'none' },
                        {},
                        found(),
                    ),
                );
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_POLL_MS);
            });
            expect(pc.count(PC)).toBe(3);
            await pc
                .last(PC)
                .answer(
                    linux(
                        { kind: 'installed', version: '2.7.0', from: '2.6.0' },
                        { kind: 'none' },
                        { installed: '2.7.0' },
                    ),
                );
            expect(h.result.current.data).toMatchObject({ installed: '2.7.0' });
            h.unmount();
        } finally {
            vi.useRealTimers();
        }
    });

    it('an older answer arriving after a newer one is dropped', async () => {
        vi.useFakeTimers({
            toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
        });
        try {
            const pc = heldPc();
            const h = renderHook(() => useUpdates());
            await pc.last(PC).answer(answer({ kind: 'checking' }));
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_POLL_MS);
            });
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_POLL_MS);
            });
            const [, , older, newer] = pc.asked.filter(a => a.what === PC);
            await newer?.answer(answer({ kind: 'up-to-date' }));
            await older?.answer(answer({ kind: 'checking' }));
            expect(h.result.current.data).toMatchObject({ status: { kind: 'up-to-date' } });
            h.unmount();
        } finally {
            vi.useRealTimers();
        }
    });

    it('a lost answer keeps what was shown, says so, and the next one clears it', async () => {
        vi.useFakeTimers({
            toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const pc = heldPc();
            const h = renderHook(() => useUpdates());
            await pc.last(PC).answer(answer({ kind: 'up-to-date' }));
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_IDLE_POLL_MS);
            });
            await pc.last(PC).drop();
            expect(h.result.current.error).toBe(UNREACHED);
            expect(h.result.current.data).toMatchObject({ status: { kind: 'up-to-date' } });
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_IDLE_POLL_MS);
            });
            await pc.last(PC).answer(answer({ kind: 'up-to-date' }));
            expect(h.result.current.error).toBeNull();
            expect(h.result.current.data).toMatchObject({ status: { kind: 'up-to-date' } });
            h.unmount();
        } finally {
            warn.mockRestore();
            vi.useRealTimers();
        }
    });

    const fakeTime = () =>
        vi.useFakeTimers({
            toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'],
        });

    it('UPDATES-46: with the page open and nothing running it asks every 30 s, and again when the link returns or the page wakes', async () => {
        fakeTime();
        try {
            const pc = heldPc();
            const h = renderHook(() => useUpdates());
            await pc.last(PC).answer(answer({ kind: 'up-to-date' }));
            expect(pc.count(PC)).toBe(1);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_IDLE_POLL_MS - 1);
            });
            expect(pc.count(PC)).toBe(1);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1);
            });
            expect(pc.count(PC)).toBe(2);
            await pc.last(PC).answer(answer({ kind: 'up-to-date' }));
            act(() => {
                window.dispatchEvent(new Event('online'));
            });
            expect(pc.count(PC)).toBe(3);
            act(() => {
                document.dispatchEvent(new Event('visibilitychange'));
            });
            expect(pc.count(PC)).toBe(4);
            h.unmount();
            act(() => {
                window.dispatchEvent(new Event('online'));
            });
            expect(pc.count(PC)).toBe(4);
        } finally {
            vi.useRealTimers();
        }
    });

    it('UPDATES-46: while an update installs, reads lost for under 10 minutes say nothing; after that they do', async () => {
        fakeTime();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const pc = heldPc();
            const h = renderHook(() => useUpdates());
            await pc
                .last(PC)
                .answer(
                    linux(
                        { kind: 'working', step: 'installing', version: '2.7.0' },
                        { kind: 'none' },
                        {},
                        found(),
                    ),
                );
            await pc.last(PC).drop();
            expect(h.result.current.error).toBeNull();
            for (
                let passed = 0;
                passed < UPDATES_HOLD_MS - UPDATES_POLL_MS;
                passed += UPDATES_POLL_MS
            ) {
                await act(async () => {
                    await vi.advanceTimersByTimeAsync(UPDATES_POLL_MS);
                });
                await pc.last(PC).drop();
            }
            expect(h.result.current.error).toBeNull();
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_POLL_MS);
            });
            await pc.last(PC).drop();
            expect(h.result.current.error).toBe(UNREACHED);
            /* an answer starts the count again */
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_POLL_MS);
            });
            await pc
                .last(PC)
                .answer(
                    linux(
                        { kind: 'working', step: 'installing', version: '2.7.0' },
                        { kind: 'none' },
                        {},
                        found(),
                    ),
                );
            expect(h.result.current.error).toBeNull();
            await act(async () => {
                await vi.advanceTimersByTimeAsync(UPDATES_POLL_MS);
            });
            await pc.last(PC).drop();
            expect(h.result.current.error).toBeNull();
            h.unmount();
        } finally {
            warn.mockRestore();
            vi.useRealTimers();
        }
    });

    it('UPDATES-46: a press that was lost, older than an answer already taken, says nothing', async () => {
        fakeTime();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const pc = heldPc();
            const h = renderHook(() => useUpdates());
            await pc.last(PC).answer(answer({ kind: 'up-to-date' }));
            act(() => h.result.current.act({ route: 'check', body: {} }));
            act(() => {
                window.dispatchEvent(new Event('online'));
            });
            await pc.last(PC).answer(answer({ kind: 'up-to-date' }));
            await pc.last('POST /api/updates/check').drop();
            expect(h.result.current.error).toBeNull();
            /* one newer than the answer taken is said */
            act(() => h.result.current.act({ route: 'check', body: {} }));
            await pc.last('POST /api/updates/check').drop();
            expect(h.result.current.error).toBe(UNREACHED);
            h.unmount();
        } finally {
            warn.mockRestore();
            vi.useRealTimers();
        }
    });

    it('UPDATES-46, UPDATES-47: the words when it cannot be read say no "PC"', () => {
        expect(UNREACHED).toBe("Mabel's update status couldn't be read.");
    });
});
