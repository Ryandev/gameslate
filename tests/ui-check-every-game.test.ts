// @vitest-environment jsdom
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PackData } from '@mabelguide/sdk';
import { PANEL_ORDER } from '../packages/web/src/settings/appConfig.js';
import { packOffersPanel } from '../packages/web/src/widgets/common.js';
import { newGameState, problemsAt } from '../tools/demo-open-daemon.mjs';
import { INSTALLED, LOCK } from '../tools/demo-stamp.mjs';
import {
    faultsIn,
    gameParts,
    offeredTabs,
    openedLines,
    openEveryFold,
    pluginsToOpen,
    readPage,
    tabsProblem,
} from '../tools/ui-check-every-game.mjs';
import { PANEL_LABEL } from '../tools/ui-check-nav.mjs';

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
    document.body.innerHTML = '';
});

const lock = (pins: Record<string, string>) =>
    JSON.stringify({ plugins: Object.entries(pins).map(([id, sha256]) => ({ id, sha256 })) });

/** A checkout with plugins `one` and `two` built and pinned; `local` are those an unreleased build replaced. */
function checkout(local: string[] = []): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-every-game-'));
    roots.push(root);
    const write = (file: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), text);
    };
    for (const id of ['one', 'two'])
        write(
            `dist/plugins/${id}/manifest.json`,
            JSON.stringify({ id, version: '1.0.0', games: [{ id: `${id}-game` }] }),
        );
    write(LOCK, lock({ one: 'a', two: 'b' }));
    write(INSTALLED, JSON.stringify({ pins: [], local }));
    return root;
}

/* a git that has a lock at some commits and no others */
const gitWith =
    (locks: Record<string, string>) =>
    ([, what = '']: string[]): string => {
        const text = locks[what.replace(`:${LOCK}`, '')];
        if (text === undefined) throw new Error(`no ${what}`);
        return text;
    };

function opened(root: string, locks: Record<string, string>, env: Record<string, string> = {}) {
    const said: string[] = [];
    const plugins = pluginsToOpen(root, {
        env,
        git: gitWith(locks),
        say: (line: string) => void said.push(line),
    });
    return { ids: plugins.map(plugin => plugin.id), said };
}

describe('the plugins a demo opens every game of', () => {
    const SAME = lock({ one: 'a', two: 'b' });

    it('DEMO-83: the unreleased builds alone, whatever the pins say', () => {
        const at = { 'origin/main': lock({ one: 'old', two: 'old' }) };
        expect(opened(checkout(['two']), at).ids).toEqual(['two']);
    });

    it('DEMO-83: with none, the pins that main has another release of, or none', () => {
        expect(opened(checkout(), { 'origin/main': lock({ one: 'a', two: 'old' }) }).ids).toEqual([
            'two',
        ]);
        expect(opened(checkout(), { 'origin/main': lock({ two: 'b' }) }).ids).toEqual(['one']);
    });

    it('DEMO-83: counts from the last commit where there is no origin/main, and says when nothing changed', () => {
        expect(opened(checkout(), { HEAD: lock({ one: 'old', two: 'b' }) }).ids).toEqual(['one']);
        const { ids, said } = opened(checkout(), { HEAD: SAME });
        expect(ids).toEqual([]);
        expect(said.join()).toContain('no pinned plugin changed since HEAD');
    });

    it('DEMO-83: a lock that can be read at neither stops the run', () => {
        expect(() => opened(checkout(), {})).toThrow(/can't be read at origin\/main/);
    });

    it('DEMO-83: MABEL_DEMO_OPEN=all opens every plugin, and no other word is taken', () => {
        const at = { 'origin/main': SAME };
        expect(opened(checkout(), at, { MABEL_DEMO_OPEN: 'all' }).ids).toEqual(['one', 'two']);
        expect(() => opened(checkout(), at, { MABEL_DEMO_OPEN: 'ps1' })).toThrow(/only "all"/);
    });
});

const games = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `g${index}` }));

describe('what the run says it opened', () => {
    const plugins = [
        { id: 'one', version: '1.2.0', games: games(3) },
        { id: 'two', version: '0.1.0', games: games(2) },
    ];

    it('DEMO-84: a line for each plugin, and one with no game opened fails', () => {
        const { lines, failures } = openedLines(plugins, new Set(['one/g0', 'one/g2']), new Set());
        expect(lines).toEqual([
            'ui:demo: one 1.2.0: 2 of 3 games opened',
            'ui:demo: two 0.1.0: 0 of 2 games opened',
        ]);
        expect(failures).toEqual(['[two 0.1.0] none of its 2 games was opened']);
    });

    it('DEMO-84: a game opened twice is named in its plugin’s line, in a run that passes too', () => {
        const all = new Set(['one/g0', 'one/g1', 'one/g2', 'two/g0', 'two/g1']);
        const { lines, failures } = openedLines(plugins, all, new Set(['one/g1', 'one/g2']));
        expect(lines).toEqual([
            'ui:demo: one 1.2.0: 3 of 3 games opened, 2 twice: g1, g2',
            'ui:demo: two 0.1.0: 2 of 2 games opened',
        ]);
        expect(failures).toEqual([]);
    });

    it('DEMO-83: every game is in one part, and each part has its own name', () => {
        const parts = gameParts([{ id: 'many', version: '1.0.0', games: games(21) }], {});
        expect(parts.map(part => part.name)).toEqual([
            'many’s games, 1 of 3',
            'many’s games, 2 of 3',
            'many’s games, 3 of 3',
        ]);
    });
});

describe('a page with nothing on it', () => {
    const shown = (inner: string) => {
        document.body.innerHTML = `<main class="fm-main">${inner}</main>`;
        return readPage();
    };
    const FRAME =
        '<div class="p-page-tools"><h1>Ref</h1><svg></svg></div><div class="inv-subtabs">Main</div><nav class="ref-bar">A</nav>';

    it('DEMO-83: its title and sub-tabs are not something on it', () => {
        expect(shown(FRAME)).toEqual({ words: '', pictures: 0 });
        document.body.innerHTML = '';
        expect(readPage()).toEqual({ words: '', pictures: 0 });
    });

    it('DEMO-83: words or a picture are, and reading leaves the page as it was', () => {
        expect(shown(`${FRAME}<p>A hall.</p>`)).toEqual({ words: 'A hall.', pictures: 0 });
        expect(shown(`${FRAME}<svg></svg>`)).toEqual({ words: '', pictures: 1 });
        expect(document.querySelector('.p-page-tools')).not.toBeNull();
    });
});

it('DEMO-83: a game just begun has each of its counters at nothing, none left out', () => {
    const parts = { counterIds: ['coins', 'lives'], placeIds: ['menus', 'hall'], difficulties: [] };
    const { gameId, state } = newGameState('g', parts);
    expect(gameId).toBe('g');
    expect(state).toMatchObject({ counters: { coins: 0, lives: 0 }, inventory: [], flags: {} });
    expect(state).not.toHaveProperty('difficulty');
});

it('DEMO-83: it stands at a place its own map data names, and on a difficulty where it has some', () => {
    const of = (placeIds: string[], difficulties: string[]) =>
        newGameState('g', { counterIds: [], placeIds, difficulties }).state;
    expect(of(['hall', 'menus'], ['easy', 'hard'])).toMatchObject({
        locationId: 'hall',
        difficulty: 'easy',
    });
    expect(of(['menus'], [])).toMatchObject({ locationId: 'menus' });
    expect(of([], [])).toMatchObject({ locationId: 'nowhere' });
});

it('DEMO-83: a problem Mabel lists is read with the plugin’s own words, and a list not given stops the part', async () => {
    const answers: Record<string, unknown> = {
        '/api/problems': {
            problems: [{ id: 4, record: { problem: { kind: 'threw', gameId: 'g' } } }],
        },
        '/api/problems/messages': { messages: [{ id: 4, text: 'no such page' }] },
    };
    const server = http.createServer((request, response) => {
        const answer = answers[request.url ?? ''];
        response.writeHead(answer === undefined ? 404 : 200).end(JSON.stringify(answer ?? {}));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    const url = `http://127.0.0.1:${address.port}/`;
    try {
        expect(await problemsAt(url)).toEqual([
            { id: 4, kind: 'threw', text: '{"kind":"threw","gameId":"g"} no such page' },
        ]);
        delete answers['/api/problems/messages'];
        await expect(problemsAt(url)).rejects.toThrow('no api/problems/messages (404');
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});

it('DEMO-83: a problem is told once: past its time, at what the state lacks, or the game’s own fault', () => {
    const late = { id: 1, kind: 'over-time', text: 'late' };
    const noSkill = { id: 2, kind: 'threw', text: '{} no skill is not a Doom 64 skill' };
    const other = { id: 3, kind: 'threw', text: '{} no place hall' };
    const toldOf = new Set<number>();
    const problems = [late, noSkill, other];
    expect(faultsIn('doom-64', problems, toldOf)).toEqual({
        late: [late],
        lacking: [noSkill],
        faults: [other],
    });
    expect(faultsIn('doom-64', problems, toldOf)).toEqual({ late: [], lacking: [], faults: [] });
    expect(faultsIn('g', [noSkill], new Set()).faults).toEqual([noSkill]);
});

describe('the tabs a game must have', () => {
    const section = { id: 'places', title: 'Places', entries: [] };
    const waits = { ...section, when: { flag: 'met' } };
    const packWith = (reference: object[], panels?: { map: false }) => ({
        catalogue: { reference },
        ...(panels ? { panels } : {}),
    });

    it.each([
        ['all four', packWith([section]), ['Map', 'Inventory', 'Missions', 'Ref'], []],
        ['no Ref without a section', packWith([]), ['Map', 'Inventory', 'Missions'], []],
        [
            'no Map where the pack says so',
            packWith([], { map: false }),
            ['Inventory', 'Missions'],
            [],
        ],
        ['Ref perhaps', packWith([waits]), ['Map', 'Inventory', 'Missions'], ['Ref']],
    ])('DEMO-83: %s', (_what, pack, must, may) => {
        expect(offeredTabs(pack)).toEqual({ must, may });
    });

    it('DEMO-83: they are those the web app offers', () => {
        for (const pack of [
            packWith([section]),
            packWith([]),
            packWith([section], { map: false }),
        ]) {
            const offered = PANEL_ORDER.filter(
                panel =>
                    panel !== 'chat' && packOffersPanel(pack as unknown as PackData, panel, false),
            );
            expect(offeredTabs(pack).must).toEqual(offered.map(panel => PANEL_LABEL[panel]));
        }
    });

    it('DEMO-83: one missing is a fault in both engines alike, and so is one not offered', () => {
        const offered = { must: ['Map', 'Inventory'], may: ['Ref'] };
        expect(tabsProblem(['Map', 'Inventory'], offered)).toBe('');
        expect(tabsProblem(['Map', 'Inventory', 'Ref'], offered)).toBe('');
        expect(tabsProblem(['Map'], offered)).toBe('has no Inventory, which its pack offers');
        expect(tabsProblem(['Map', 'Inventory', 'Missions'], offered)).toBe(
            "has Missions, which its pack doesn't offer",
        );
    });
});

it('DEMO-83: every fold is opened, and one that stays closed or has nothing under it is named', async () => {
    const head = (name: string) =>
        `<button class="ref-acc-head" aria-expanded="false">${name}</button>`;
    document.body.innerHTML = ['Full', 'Bare', 'Stuck']
        .map(name => `<section class="ref-acc">${head(name)}</section>`)
        .join('');
    for (const button of document.querySelectorAll('button')) {
        button.checkVisibility = () => true;
        if (button.textContent === 'Stuck') continue;
        button.addEventListener('click', () => {
            button.setAttribute('aria-expanded', 'true');
            button.insertAdjacentHTML(
                'afterend',
                button.textContent === 'Full' ? '<p>x</p>' : '<p></p>',
            );
        });
    }
    expect(await openEveryFold(2)).toEqual({ closed: ['Stuck'], bare: ['Bare'] });
});

it('DEMO-83: on GitHub the pins are compared with main, never with the commit itself', () => {
    const at = { HEAD: lock({ one: 'a', two: 'b' }) };
    expect(() => opened(checkout(), at, { GITHUB_ACTIONS: 'true' })).toThrow(
        /can't be read at origin/,
    );
});
