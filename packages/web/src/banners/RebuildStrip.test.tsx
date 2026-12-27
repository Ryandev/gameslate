import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { RebuildWhileIdle } from './RebuildWhileIdle.js';
import { RebuildStrip, RebuildStripSlot } from './RebuildStrip.js';

type SlotModel = Parameters<typeof RebuildStripSlot>[0]['m'];

const model = (over: Record<string, unknown> = {}) => {
    const openPlugin = vi.fn();
    const m = {
        gameId: 'cv',
        pack: { title: 'Castlevania', buildsAssets: true },
        mapsOlderBy: 'plug',
        mapsOlderVersion: '0.3.0',
        shell: { openPlugin, showGlobalSettings: false },
        ...over,
    } as unknown as SlotModel;
    return { m, openPlugin };
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('the toast that says a game needs its maps rebuilt', () => {
    it('SHELL-53: names the game, says to rebuild, and Rebuild opens the plugin card without building', () => {
        const fetchFn = vi.fn(() => Promise.resolve(new Response(null, { status: 404 })));
        vi.stubGlobal('fetch', fetchFn);
        const { m, openPlugin } = model();
        const t = render(<RebuildStripSlot m={m} mayChange />);
        expect(t.text()).toContain(
            "Castlevania has an update. Rebuild its maps to see what's new.",
        );
        expect(t.text()).not.toMatch(/\d\.\d/);
        t.click(t.button('Rebuild'));
        expect(openPlugin).toHaveBeenCalledWith('plug');
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('SHELL-53: nothing when the maps are current, none were built or the plugin cannot rebuild', () => {
        for (const over of [
            { mapsOlderBy: null, mapsOlderVersion: null },
            { mapsOlderBy: null },
            { mapsOlderVersion: null },
            { gameId: null },
        ]) {
            const t = render(<RebuildStripSlot m={model(over).m} mayChange />);
            expect(t.container.innerHTML).toBe('');
            t.unmount();
        }
    });

    it('SHELL-53: a page that may not change plugins is told the main device can, with no Rebuild', () => {
        const t = render(<RebuildStripSlot m={model().m} mayChange={false} />);
        expect(t.text()).toContain('Castlevania has an update.');
        expect(t.text()).toContain('the main device can do it');
        expect(t.container.textContent).not.toMatch(/Rebuild$/);
        expect([...t.container.querySelectorAll('button')].map(b => b.textContent)).toEqual(['×']);
    });

    it('SHELL-55: dismissed stays dismissed for that game and version, through a reload, and returns with a new version', () => {
        const first = render(<RebuildStripSlot m={model().m} mayChange />);
        act(() =>
            first.container.querySelector<HTMLButtonElement>('[aria-label=Dismiss]')?.click(),
        );
        expect(first.container.innerHTML).toBe('');
        first.unmount();
        /* a reload: a new mount reads the device's store */
        const reloaded = render(<RebuildStripSlot m={model().m} mayChange />);
        expect(reloaded.container.innerHTML).toBe('');
        reloaded.unmount();
        const other = render(<RebuildStripSlot m={model({ gameId: 'other' }).m} mayChange />);
        expect(other.text()).toContain('has an update');
        other.unmount();
        const updated = render(
            <RebuildStripSlot m={model({ mapsOlderVersion: '0.4.0' }).m} mayChange />,
        );
        expect(updated.text()).toContain('has an update');
    });

    it('SHELL-56: hidden while Settings is open, back when it closes, on the other pages as before', () => {
        const on = (open: boolean) => (
            <RebuildStripSlot
                m={model({ shell: { openPlugin: vi.fn(), showGlobalSettings: open } }).m}
                mayChange
            />
        );
        const t = render(on(false));
        expect(t.text()).toContain('has an update');
        t.rerender(on(true));
        expect(t.container.innerHTML).toBe('');
        t.rerender(on(false));
        expect(t.text()).toContain('has an update');
    });

    it('SHELL-56: opening Settings is not a dismissal, and a dismissed toast stays dismissed after Settings', () => {
        const on = (open: boolean) => (
            <RebuildStripSlot
                m={model({ shell: { openPlugin: vi.fn(), showGlobalSettings: open } }).m}
                mayChange
            />
        );
        const t = render(on(false));
        t.rerender(on(true));
        t.rerender(on(false));
        expect(localStorage.length).toBe(0);
        act(() => t.container.querySelector<HTMLButtonElement>('[aria-label=Dismiss]')?.click());
        t.rerender(on(true));
        t.rerender(on(false));
        expect(t.container.innerHTML).toBe('');
    });

    it('SHELL-53: it is a polite status strip, not drawn as a toast', () => {
        const t = render(<RebuildStripSlot m={model().m} mayChange />);
        expect(t.container.querySelector('.is-failed, .maps-build-toast')).toBeNull();
        const strip = t.container.querySelector('.rebuild-strip');
        expect(strip?.getAttribute('role')).toBe('status');
    });

    it('SHELL-53: Rebuild and × are real buttons, reached in order by the keyboard', () => {
        const t = render(<RebuildStripSlot m={model().m} mayChange />);
        const buttons = [...t.container.querySelectorAll('button')];
        expect(buttons.map(b => b.textContent)).toEqual(['Rebuild', '×']);
        for (const b of buttons) expect(b.tabIndex).toBe(0);
    });

    it('SHELL-53: its style lies in the page flow and its buttons are 44px', () => {
        const css = fs.readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8');
        const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, sel]) =>
            /rebuild-strip/.test(sel ?? ''),
        );
        expect(rules.length).toBeGreaterThan(0);
        for (const [, sel, body] of rules)
            expect(body, sel).not.toMatch(/position:\s*(fixed|absolute|sticky)/);
        const buttons = rules.filter(([, sel]) => /btn|button/.test(sel ?? '')).map(r => r[2]);
        expect(buttons.join('\n')).toMatch(/min-height:\s*44px/);
        expect(buttons.join('\n')).toMatch(/min-width:\s*44px/);
    });

    it('SHELL-55: dismissing still hides it for the session when storage refuses to read or write', () => {
        const refusing = {
            getItem: () => {
                throw new Error('denied');
            },
            setItem: () => {
                throw new Error('full');
            },
        } as unknown as Storage;
        const t = render(
            <RebuildStrip
                gameId="g"
                title="G"
                pluginId="p"
                version="1"
                mayChange
                onOpen={() => undefined}
                store={refusing}
            />,
        );
        expect(t.text()).toContain('G has an update.');
        act(() => t.container.querySelector<HTMLButtonElement>('[aria-label=Dismiss]')?.click());
        expect(t.container.innerHTML).toBe('');
    });

    it('SHELL-53: without a pack title it says "This game"', () => {
        const t = render(
            <RebuildStrip
                gameId="g"
                title={null}
                pluginId="p"
                version="1"
                mayChange
                onOpen={() => undefined}
            />,
        );
        expect(t.text()).toContain('This game has an update.');
    });

    it('SHELL-54: a build under way takes its place', async () => {
        const running = {
            id: 1,
            gameId: 'cv',
            folder: 'f',
            state: 'running',
            total: 4,
            done: 1,
            built: 1,
            upToDate: 0,
            failed: 0,
            notes: [],
            failures: [],
        };
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({
                            plugins: [],
                            job: running,
                            hidden: [],
                            known: [],
                            refused: [],
                            installError: null,
                            switchesProblem: null,
                            foldersError: null,
                            blocks: { problem: null, games: [], folders: [] },
                            reading: [],
                        }),
                    ),
                ),
            ),
        );
        const t = render(<RebuildWhileIdle m={model().m} mayChange />);
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        /* the count is the cog's bar and Settings' row now (NOTICE-01, 07, 11) */
        expect(t.text()).not.toContain('Building maps');
        expect(t.text()).not.toContain('has an update');
    });
});
