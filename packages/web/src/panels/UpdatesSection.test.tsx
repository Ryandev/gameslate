import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UpdaterView, UpdateStatus } from '@mabelguide/sdk';
import { UPDATE_REFUSALS } from '@mabelguide/sdk';
import { render } from '../testing/render.js';
import { renderHook } from '../testing/renderHook.js';
import { REFUSAL_WORDS, statusWords, updateBadge } from '../connection/updates.js';
import { CORE_VERSION } from '../connection/version.js';
import { UNPAIRED_NOTE } from './pairing-notes.js';
import { UpdatesSection, useUpdates, type UpdateAction } from './UpdatesSection.js';

type View = UpdaterView;
const view = (status: UpdateStatus, on = true): View => ({
    updater: true,
    installed: '2.4.0',
    on,
    lastCheckAt: null,
    status,
    staged: null,
});

/* what the PC's answer carries for the plugins' part of the one Updates page (UPDATES-36) */
const answered = (v: View) => ({
    ...v,
    plugins: { on: true, lastCheckAt: null, lastSuccessAt: null, failure: null },
});

function section(v: View) {
    const acts: UpdateAction[] = [];
    const r = render(<UpdatesSection mayChange view={v} error={null} act={a => acts.push(a)} />);
    return { ...r, acts };
}

afterEach(() => vi.unstubAllGlobals());

describe('UpdatesSection', () => {
    it('PAIRING-17: an unpaired device sees the status, a switch it cannot change and no button, and why', () => {
        const acts: UpdateAction[] = [];
        const v = view({ kind: 'up-to-date' }, false);
        const s = render(
            <UpdatesSection mayChange={false} view={v} error={null} act={a => acts.push(a)} />,
        );
        expect(s.text()).toContain('Up to date.');
        expect(s.text()).toContain(UNPAIRED_NOTE);
        expect(s.button(/Check for updates and install them/)?.disabled).toBe(true);
        expect(s.button('Check now')).toBeUndefined();
        expect(s.button('Install now')).toBeUndefined();
        expect(acts).toEqual([]);
    });

    it('UPDATES-08: the switch says what it does and sends the other state; Check now and Install now ask the PC', () => {
        const s = section(view({ kind: 'up-to-date' }, false));
        expect(s.text()).toContain(`This PC runs Mabel 2.4.0; this page runs ${CORE_VERSION}.`);
        expect(s.text()).toContain('Up to date.');
        expect(s.text()).toContain('Never checked.');
        s.click(s.button(/Check for updates and install them/));
        s.click(s.button('Check now'));
        s.click(s.button('Install now'));
        expect(s.acts).toEqual([
            { route: 'switch', body: { on: true } },
            { route: 'check', body: {} },
            { route: 'install', body: {} },
        ]);
    });

    it('UPDATES-26: a build put back says which version didn’t start, in the warning colour, with Install now to try it again', () => {
        const s = section(view({ kind: 'put-back', version: '2.5.0' }));
        const line = s.container.querySelector('.update-warning');
        expect(line?.textContent).toBe(
            "Mabel 2.5.0 didn't start, so the version before it was put back. It won't install by itself again: Install now tries it again.",
        );
        expect(updateBadge({ kind: 'put-back', version: '2.5.0' })).toBe('Put back');
        s.click(s.button('Install now'));
        expect(s.acts).toEqual([{ route: 'install', body: {} }]);
        s.unmount();

        const unnamed = section(view({ kind: 'put-back', version: null }, false));
        expect(unnamed.container.querySelector('.update-warning')?.textContent).toBe(
            "An update didn't start, so the version before it was put back. Updates were turned off so it doesn't install again.",
        );
        expect(updateBadge({ kind: 'put-back', version: null })).toBe('Put back');
    });

    it('UPDATES-07, UPDATES-20: with no key or an unreadable record there is no switch, only the reason', () => {
        for (const [kind, said] of [
            ['no-key', 'Updates are off: this build has no update key.'],
            ['state-unreadable', "Updates are off: the update record can't be read"],
        ] as const) {
            const s = section(view({ kind }));
            expect(s.text()).toContain(said);
            expect(s.button(/Check for updates/)).toBeUndefined();
            expect(s.button('Install now')).toBeUndefined();
            s.unmount();
        }
    });

    it('UPDATES-08: a staged build’s version and notes; still said after a later check failed', () => {
        const ready = section(view({ kind: 'ready', version: '2.5.0', notes: 'Better maps.' }));
        expect(ready.text()).toContain('Mabel 2.5.0 is ready.');
        expect(ready.text()).toContain('What changed in 2.5.0Better maps.');
        ready.unmount();
        const later = section({
            ...view({ kind: 'failed', reason: 'unreachable' }),
            staged: { version: '2.5.0', notes: 'Better maps.' },
        });
        expect(later.text()).toContain('Mabel 2.5.0 is ready and installs at the next start.');
        expect(later.text()).toContain('What changed in 2.5.0Better maps.');
    });

    it('UPDATES-23: after the switch went off with a build staged, says plainly it was discarded', () => {
        const s = section(view({ kind: 'discarded', version: '2.5.0' }, false));
        expect(s.text()).toContain(
            'Updates are off, so the downloaded Mabel 2.5.0 was discarded. Nothing will install.',
        );
        expect(s.text()).not.toContain('is ready');
        expect(s.container.querySelector('.update-warning')).toBeNull();
        expect(updateBadge({ kind: 'discarded', version: '2.5.0' })).toBeUndefined();
    });

    it('UPDATES-08: a button greyed while a check runs keeps its dark plate, in the quiet ink, never faded', () => {
        const css = fs
            .readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rules = [...css.matchAll(/([^{}]*\.updates-section[^{}]*)\{([^}]*)\}/g)];
        const greyed = rules.find(
            ([, sel]) => sel?.trim() === '.updates-section .tool-btn:disabled',
        );
        expect(greyed?.[2]).toMatch(/color:\s*var\(--muted\)/);
        expect(rules.filter(([, , body]) => /opacity|filter|background/.test(body ?? ''))).toEqual(
            [],
        );
    });

    it('UPDATES-19: a refusal or failure is drawn as a warning, on a dark plate; the closed card names what wants the tester', () => {
        const s = section(view({ kind: 'refused', reason: 'zip-mismatch' }));
        expect(s.container.querySelector('.settings-plate .update-warning')?.textContent).toMatch(
            /^Update refused/,
        );
        s.unmount();
        const fine = section(view({ kind: 'up-to-date' }));
        expect(fine.container.querySelector('.update-warning')).toBeNull();
        expect(updateBadge({ kind: 'up-to-date' })).toBeUndefined();
        expect(
            updateBadge({
                kind: 'needs-yes',
                version: '2.5.0',
                notes: '',
                manifestSha256: 'a'.repeat(64),
                plugins: [],
            }),
        ).toBe('Needs your yes');
        expect(updateBadge({ kind: 'install-failed', version: '2.5.0' })).toBe('Failed');
    });

    it('UPDATES-14: a plugin asking for more is listed with what it wants; the yes names the checked release', () => {
        const s = section(
            view({
                kind: 'needs-yes',
                version: '2.5.0',
                notes: 'Better maps.',
                manifestSha256: 'a'.repeat(64),
                plugins: [
                    { id: 'ps1', name: 'PlayStation', wants: ['read files in its own folder'] },
                    { id: 'new', name: 'Newcomer', wants: [] },
                ],
            }),
        );
        expect(s.text()).toContain('Mabel 2.5.0 needs your yes');
        expect(s.text()).toContain('PlayStation');
        expect(s.text()).toContain('read files in its own folder');
        expect(s.text()).toContain('NewcomerA new plugin');
        expect(s.button('Install now')).toBeUndefined();
        s.click(s.button('Allow and install'));
        expect(s.acts).toEqual([{ route: 'accept', body: { manifestSha256: 'a'.repeat(64) } }]);
    });

    it('UPDATES-19: release notes and plugin names show as text: no link, no markup', () => {
        const s = section(
            view({
                kind: 'needs-yes',
                version: '2.5.0',
                notes: '<a href="https://evil.example">Click</a><img src=x onerror=alert(1)>',
                manifestSha256: 'a'.repeat(64),
                plugins: [{ id: 'ps1', name: '<a href="https://evil.example">x</a>', wants: [] }],
            }),
        );
        expect(s.container.querySelector('a, img')).toBeNull();
        expect(s.text()).toContain('<a href="https://evil.example">Click</a>');
    });

    it('UPDATES-19: every refusal and failure has its own words, and says nothing was installed', () => {
        const said = new Set<string>();
        for (const reason of UPDATE_REFUSALS) {
            const words = statusWords({ kind: 'refused', reason });
            expect(words).toContain(REFUSAL_WORDS[reason]);
            expect(words).toMatch(/Nothing was installed\.$/);
            said.add(words);
        }
        expect(said.size).toBe(UPDATE_REFUSALS.length);
        expect(statusWords({ kind: 'failed', reason: 'unreachable' })).toMatch(
            /couldn't reach GitHub/,
        );
        expect(statusWords({ kind: 'install-failed', version: '2.5.0' })).toMatch(
            /still runs the version before it/,
        );
    });
});

describe('useUpdates', () => {
    /* answers each request with the next of `answers`, recording what was asked */
    function pc(answers: UpdaterView[]) {
        const asked: Array<{ url: string; method: string; body: unknown }> = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init?: RequestInit) => {
                asked.push({ url, method: init?.method ?? 'GET', body: init?.body });
                const next = answers.length > 1 ? answers.shift() : answers[0];
                return Promise.resolve(new Response(JSON.stringify(next)));
            }),
        );
        return asked;
    }
    const settle = () =>
        act(async () => {
            await vi.advanceTimersByTimeAsync(0);
        });

    it('UPDATES-09: asks again while a check runs, and stops when it ends', async () => {
        vi.useFakeTimers();
        try {
            /* the first answer, and the one read again when "checking" starts the poll */
            const asked = pc([
                answered(view({ kind: 'checking' })),
                answered(view({ kind: 'checking' })),
                answered(view({ kind: 'up-to-date' })),
            ]);
            const h = renderHook(() => useUpdates());
            await settle();
            expect(h.result.current.data).toMatchObject({ status: { kind: 'checking' } });
            await act(async () => {
                await vi.advanceTimersByTimeAsync(2000);
            });
            expect(h.result.current.data).toMatchObject({ status: { kind: 'up-to-date' } });
            const count = asked.length;
            await act(async () => {
                await vi.advanceTimersByTimeAsync(10_000);
            });
            expect(asked).toHaveLength(count);
            h.unmount();
        } finally {
            vi.useRealTimers();
        }
    });

    it('UPDATES-08: a change is posted, and the answer is what the card shows', async () => {
        vi.useFakeTimers();
        try {
            const asked = pc([
                answered(view({ kind: 'up-to-date' }, false)),
                answered(view({ kind: 'up-to-date' }, true)),
            ]);
            const h = renderHook(() => useUpdates());
            await settle();
            act(() => h.result.current.act({ route: 'switch', body: { on: true } }));
            await settle();
            expect(asked.at(-1)).toEqual({
                url: '/api/updates/switch',
                method: 'POST',
                body: '{"on":true}',
            });
            expect(h.result.current.data).toMatchObject({ on: true });
            h.unmount();
        } finally {
            vi.useRealTimers();
        }
    });
});
