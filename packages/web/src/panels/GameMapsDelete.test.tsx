import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull, type JobStatus, type MapsBuilt } from '@gameslate/sdk';
import { CHANGED } from '../hooks/usePlugins.js';
import { gamesOf, type GameEntry, type PluginGame } from '../settings/games-list.js';
import { pluginsApi, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { GamePage } from './GamePage.js';
import { MayChange } from './PluginFiles.js';

/* Delete on a game's page and its popup (SETTINGS-696, 697, 699). */

const MB = 1024 * 1024;
const BUILT: MapsBuilt = {
    state: 'built',
    at: '2026-12-01T10:00:00.000Z',
    code: { state: 'current' },
};
const first = pluginView().games[0];
guardNotNull(first, 'the fixture has a game');
const baseGame = first;

function entryOf(over: { maps?: PluginGame['maps']; blocked?: boolean } = {}): GameEntry {
    const game = {
        ...baseGame,
        id: 'mk',
        title: 'Mario Kart',
        maps: over.maps ?? baseGame.maps,
        blocked: over.blocked ?? baseGame.blocked,
    };
    const plugin = pluginView({ games: [game] });
    const entry = gamesOf([plugin])[0];
    if (entry === undefined) throw new Error('one game');
    return entry;
}

interface Calls {
    deletes: unknown[];
}

/* the PC: Storage lists mk at 5 MB; a delete answers as `del` says */
function stubPc(del: { status: number; body: unknown } | 'down'): Calls {
    const calls: Calls = { deletes: [] };
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string, init?: RequestInit) => {
            if (url === '/api/storage') {
                return Promise.resolve(
                    new Response(
                        JSON.stringify({
                            totalBytes: 9 * MB,
                            maps: [{ gameId: 'mk', bytes: 5 * MB }],
                        }),
                    ),
                );
            }
            if (url === '/api/maps/delete') {
                calls.deletes.push(JSON.parse(typeof init?.body === 'string' ? init.body : 'null'));
                if (del === 'down') return Promise.reject(new Error('offline'));
                return Promise.resolve(
                    new Response(JSON.stringify(del.body), { status: del.status }),
                );
            }
            return Promise.resolve(new Response('{}', { status: 404 }));
        }),
    );
    return calls;
}

function page(entry: GameEntry, over: { mayChange?: boolean; job?: JobStatus | null } = {}) {
    return render(
        <MayChange.Provider value={over.mayChange ?? true}>
            <GamePage
                entry={entry}
                playing={false}
                job={over.job ?? null}
                api={pluginsApi()}
                foldersError={null}
                home={undefined}
            />
        </MayChange.Provider>,
    );
}

const settle = () =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
const dialog = (r: ReturnType<typeof render>) => r.container.querySelector('[role="dialog"]');
const popupButtons = (r: ReturnType<typeof render>) =>
    [...(dialog(r)?.querySelectorAll('button') ?? [])].map(b => b.textContent);

afterEach(() => vi.unstubAllGlobals());

describe('Delete on a game’s page', () => {
    it('SETTINGS-696: built maps show Delete beside Rebuild, a red outline and a red word', () => {
        stubPc({ status: 200, body: { freedBytes: 1 } });
        const r = page(entryOf({ maps: BUILT }));
        const names = [...r.container.querySelectorAll('.game-maps-head button')].map(
            b => b.textContent,
        );
        expect(names).toEqual(['Rebuild', 'Delete']);
        expect(r.button('Delete')?.className).toContain('settings-btn-danger');
    });

    it('SETTINGS-696: no maps built, a device that may not change settings, or this game building: none', () => {
        stubPc({ status: 200, body: { freedBytes: 1 } });
        expect(page(entryOf({ maps: { state: 'none' } })).button('Delete')).toBeUndefined();
        expect(
            page(entryOf({ maps: BUILT }), { mayChange: false }).button('Delete'),
        ).toBeUndefined();
        const running = { gameId: 'mk', state: 'running' } as JobStatus;
        expect(page(entryOf({ maps: BUILT }), { job: running }).button('Delete')).toBeUndefined();
    });

    it('SETTINGS-696: with the game’s files off there is no Build, and Delete is still there', () => {
        stubPc({ status: 200, body: { freedBytes: 1 } });
        const r = page(entryOf({ maps: BUILT, blocked: true }));
        expect(r.button('Rebuild')).toBeUndefined();
        expect(r.button('Delete')).toBeDefined();
    });

    it('SETTINGS-696: maps the PC can’t tell about may be there, so Delete is offered', () => {
        stubPc({ status: 200, body: { freedBytes: 1 } });
        const unknown: MapsBuilt = { state: 'unknown', reason: 'a damaged record', code: null };
        expect(page(entryOf({ maps: unknown })).button('Delete')).toBeDefined();
    });
});

describe('the Delete popup', () => {
    it('SETTINGS-697: says what goes with Storage’s size, what stays, and that Build makes them again', async () => {
        stubPc({ status: 200, body: { freedBytes: 1 } });
        const r = page(entryOf({ maps: BUILT }));
        r.click(r.button('Delete'));
        await settle();
        const text = dialog(r)?.textContent ?? '';
        expect(text).toContain('Delete the maps for Mario Kart?');
        expect(text).toContain('Its built maps, freeing 5.0 MB.');
        expect(text).toContain('Your game’s files and saves, and your notes and pins.');
        expect(text).toContain('Build makes the maps again.');
        expect(text).toContain('won’t build them by itself while you play');
        expect(popupButtons(r)).toEqual(['Cancel', 'Delete']);
        expect(dialog(r)?.querySelector('.settings-btn-danger')?.textContent).toBe('Delete');
    });

    it('SETTINGS-697: with the files off it says they can’t be built again, and why, in the page’s words', async () => {
        stubPc({ status: 200, body: { freedBytes: 1 } });
        const r = page(entryOf({ maps: BUILT, blocked: true }));
        r.click(r.button('Delete'));
        await settle();
        const text = dialog(r)?.textContent ?? '';
        expect(text).toContain('Maps are paused (the game’s files are off).');
        expect(text).toContain('can’t build them again until that changes');
        expect(text).not.toContain('Build makes the maps again');
    });

    it('SETTINGS-697: when the PC can’t say the size, it says "the space they take" and no number', async () => {
        stubPc('down');
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new Error('offline'))),
        );
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const r = page(entryOf({ maps: BUILT }));
        r.click(r.button('Delete'));
        await settle();
        expect(dialog(r)?.textContent).toContain('Its built maps, freeing the space they take.');
    });

    it('SETTINGS-699: a delete that works sends the game’s id only, says the page to read again and closes', async () => {
        const calls = stubPc({ status: 200, body: { freedBytes: 5 * MB } });
        const changed = vi.fn();
        window.addEventListener(CHANGED, changed);
        const r = page(entryOf({ maps: BUILT }));
        r.click(r.button('Delete'));
        await settle();
        r.click(dialog(r)?.querySelectorAll('button')[1]);
        await settle();
        window.removeEventListener(CHANGED, changed);
        expect(calls.deletes).toEqual([{ gameId: 'mk' }]);
        expect(changed).toHaveBeenCalledTimes(1);
        expect(dialog(r)).toBeNull();
    });

    it('SETTINGS-722: maps gone but a folder left is not a failure: the page reads again and the popup says what is left', async () => {
        stubPc({ status: 200, body: { freedBytes: 3 * MB, leftover: true } });
        const changed = vi.fn();
        window.addEventListener(CHANGED, changed);
        const r = page(entryOf({ maps: BUILT }));
        r.click(r.button('Delete'));
        await settle();
        r.click(dialog(r)?.querySelectorAll('button')[1]);
        await settle();
        window.removeEventListener(CHANGED, changed);
        expect(changed).toHaveBeenCalledTimes(1);
        const said = dialog(r)?.textContent ?? '';
        expect(said).toContain(
            'The maps are gone, but some files couldn’t be removed yet. GameSlate removes them when it next starts.',
        );
        expect(said).not.toContain('didn’t delete');
        expect(popupButtons(r)).toEqual(['Close']);
        r.click(r.button('Close'));
        expect(dialog(r)).toBeNull();
    });

    it('SETTINGS-699: a delete the PC refuses leaves the popup open with its reason, gone when it is opened again', async () => {
        stubPc({ status: 409, body: { error: 'the maps for that game are being built' } });
        const changed = vi.fn();
        window.addEventListener(CHANGED, changed);
        const r = page(entryOf({ maps: BUILT }));
        r.click(r.button('Delete'));
        await settle();
        r.click(dialog(r)?.querySelectorAll('button')[1]);
        await settle();
        window.removeEventListener(CHANGED, changed);
        expect(dialog(r)?.textContent).toContain(
            'The PC didn’t delete: the maps for that game are being built.',
        );
        expect(popupButtons(r)).toEqual(['Cancel', 'Delete']);
        expect(changed).not.toHaveBeenCalled();
        r.click(r.button('Cancel'));
        expect(dialog(r)).toBeNull();
        r.click(r.button('Delete'));
        await settle();
        expect(dialog(r)?.textContent).not.toContain('didn’t delete');
    });

    it('SETTINGS-696: a first build that was stopped leaves parts, so Delete is offered, and not when the PC says none is there', () => {
        stubPc({ status: 200, body: { freedBytes: 1 } });
        const stopped: MapsBuilt = { state: 'none', someBuilt: true, cancelled: true };
        expect(page(entryOf({ maps: stopped })).button('Delete')).toBeDefined();
        const gone: MapsBuilt = { state: 'none', cancelled: true };
        expect(page(entryOf({ maps: gone })).button('Delete')).toBeUndefined();
    });

    it('SETTINGS-697: says the maps stay unbuilt until the plugin is updated', async () => {
        stubPc({ status: 200, body: { freedBytes: 1 } });
        const r = page(entryOf({ maps: BUILT }));
        r.click(r.button('Delete'));
        await settle();
        expect(dialog(r)?.textContent).toContain('while you play, until its plugin is updated.');
    });

    it('SETTINGS-699: while the PC answers, Cancel, Escape and the backdrop do nothing, and a failure is then still shown', async () => {
        stubPc('down');
        const r = page(entryOf({ maps: BUILT }));
        r.click(r.button('Delete'));
        await settle();
        let fail: (e: Error) => void = () => undefined;
        vi.stubGlobal(
            'fetch',
            vi.fn(
                () =>
                    new Promise<Response>((_resolve, reject) => {
                        fail = reject;
                    }),
            ),
        );
        r.click(dialog(r)?.querySelectorAll('button')[1]);
        r.click(r.button('Cancel'));
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        });
        r.click(r.container.querySelector<HTMLElement>('.settings-popup-backdrop') ?? undefined);
        expect(dialog(r)).not.toBeNull();
        expect(popupButtons(r)).toEqual(['Cancel', 'Deleting…']);
        fail(new Error('offline'));
        await settle();
        expect(dialog(r)?.textContent).toContain('The PC didn’t delete: offline.');
    });

    it('SETTINGS-699: a PC that can’t be reached is said, never a freed size', async () => {
        stubPc('down');
        const r = page(entryOf({ maps: BUILT }));
        r.click(r.button('Delete'));
        await settle();
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new Error('offline'))),
        );
        r.click(dialog(r)?.querySelectorAll('button')[1]);
        await settle();
        expect(dialog(r)?.textContent).toContain('The PC didn’t delete: offline.');
    });
});
