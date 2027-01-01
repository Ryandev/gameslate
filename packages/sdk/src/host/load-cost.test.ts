import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PluginManifestSchema, SDK_API } from '../plugin-package/manifest.js';
import { LOAD_LIMITS, loadCostLine, loadCostProblem, loadCosts } from './load-cost.js';
import { loadQuickJs } from './quickjs-guest.js';
import { byGamePlugin, describing, pack, source } from './testing/by-game-plugin.js';
import { stillClock } from './testing/still-clock.js';
import { validatePlugin } from './validate.js';

/* What a plugin's load costs, counted (TEMPLATE-34, TEMPLATE-35). No limit here is on time: the
 * tests that run heavy code name a timeout with room for a busy machine. */
const ROOM_MS = 120_000;

const dirs: string[] = [];
const kept = (dir: string): string => {
    dirs.push(dir);
    return dir;
};
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/* a built plugin of two games in one file; `making` is the code that gives `big` its catalogue's item guide */
function builtPlugin(making: string) {
    const dir = kept(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-load-cost-')));
    const packs = [pack('small'), pack('big')];
    const code = `
        const packs = ${JSON.stringify(packs)};
        const conditions = {};
        const itemGuide = (() => { ${making} })();
        Object.assign(packs[1].catalogue, { conditions, itemGuide });
        globalThis.__gs = { describe: () => JSON.stringify({ id: 'demo', packs, sources: ${JSON.stringify([source('small'), source('big')])} }) };
    `;
    fs.writeFileSync(path.join(dir, 'live.js'), code);
    const builds = [{ id: 'abc', name: 'abc.exe', kind: 'program' }];
    const manifest = PluginManifestSchema.parse({
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        sdkApi: SDK_API,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: createHash('sha256').update(code).digest('hex') },
        games: ['small', 'big'].map(id => ({ id, title: id, builds })),
    });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    return { dir, manifest };
}
/* what stopped the Super Nintendo plugin: a long condition, worked out from the story's steps, for each row */
const LONG_CONDITION = `
    const steps = Array.from({ length: 400 }, (_, i) => ({ id: 'step-' + i, chapter: i % 60 }));
    const told = () => ({ any: Array.from({ length: 60 }, (_, chapter) => ({
        flag: 'after-' + steps.filter(step => step.chapter === chapter).pop().id })) });`;
const ROWS = `Array.from({ length: 185 }, (_, i) => ({ id: 'row-' + i, rows: [{ revealWhen: when(i) }] }))`;
const COPIED = `${LONG_CONDITION} const when = () => told(); return ${ROWS};`;
const NAMED = `${LONG_CONDITION} conditions.told = told(); const when = () => ({ ref: 'told' }); return ${ROWS};`;

const costOf = async ({ dir, manifest }: ReturnType<typeof builtPlugin>) => {
    const costs = loadCosts(await loadQuickJs(), dir, manifest);
    expect(costs).toHaveLength(1);
    const [cost] = costs;
    if (cost === undefined) throw new Error('no cost');
    return cost;
};
const validated = (dir: string) => validatePlugin(dir, { log: () => {}, now: stillClock });

describe('what a load costs', () => {
    it(
        'TEMPLATE-34: a catalogue of repeated conditions is refused on its steps, though its letters are few',
        async () => {
            const built = builtPlugin(COPIED);
            const cost = await costOf(built);
            expect(cost.steps).toBeGreaterThan(LOAD_LIMITS.steps);
            expect(cost.letters).toBeLessThan(LOAD_LIMITS.letters / 4);
            /* the same work is the same count, however busy the machine is */
            expect((await costOf(built)).steps).toBe(cost.steps);
            const { problems, report } = await validated(built.dir);
            expect(report).toEqual([]);
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(
                /^load: [\d,]+ of 250 steps, .*stops a plugin that takes 3 s/,
            );
        },
        ROOM_MS,
    );

    it(
        'TEMPLATE-35: the refusal names the game, the condition written again, where it stands, and how to write it once',
        async () => {
            const [problem = ''] = (await validated(builtPlugin(COPIED).dir)).problems;
            expect(problem).toContain('the one that costs most: big.');
            expect(problem).toContain('stands 185 times, first at itemGuide.0.rows.0.revealWhen');
            expect(problem).toContain(
                "in the catalogue's `conditions`, and put { ref: '<its name>' }",
            );
            /* done as it says, the same plugin is well within */
            const named = await costOf(builtPlugin(NAMED));
            expect(loadCostProblem(named)).toBeUndefined();
            expect(named.steps).toBeLessThan(LOAD_LIMITS.steps / 4);
        },
        ROOM_MS,
    );

    it('TEMPLATE-34: a build within the limits has its numbers printed, with its largest game', async () => {
        const built = builtPlugin('return [];');
        const line = loadCostLine(await costOf(built));
        expect(line).toMatch(
            /^load: \d+ of 250 steps, [\d,]+ of 4,000,000 letters; most letters: big, \d+$/,
        );
        const { report, problems } = await validated(built.dir);
        expect(report).toContain(`  ${line}`);
        expect(problems.filter(problem => problem.startsWith('load'))).toEqual([]);
    });

    it('TEMPLATE-34: each limit refuses by itself, and only past it', () => {
        const at = (steps: number, letters: number) =>
            loadCostProblem({ steps, letters, games: [{ id: 'big', letters, catalogue: {} }] });
        expect(at(LOAD_LIMITS.steps, LOAD_LIMITS.letters)).toBeUndefined();
        expect(at(LOAD_LIMITS.steps + 1, 1)).toContain('251 of 250 steps');
        expect(at(1, LOAD_LIMITS.letters + 1)).toContain('4,000,001 of 4,000,000 letters');
        /* the heaviest released (PlayStation, 2027-01-01), and the build that was stopped */
        expect(at(185, 3_297_000)).toBeUndefined();
        expect(at(729, 3_216_168)).toContain('load: 729');
    });

    it('TEMPLATE-35: with few conditions written again it says to look for what is made anew for each row', () => {
        const games = [{ id: 'big', letters: 900, catalogue: { items: [] } }];
        const problem = loadCostProblem({ steps: 300, letters: 1000, games });
        expect(problem).toContain('a search or a table that big makes anew for each row');
        expect(problem).not.toContain('ref:');
    });

    it(
        'TEMPLATE-34: code that never ends is stopped and refused, not waited for',
        async () => {
            const cost = await costOf(builtPlugin('for (;;) {}'));
            expect(cost.games).toEqual([]);
            expect(loadCostProblem(cost)).toContain('more than 2,500 steps, so it was stopped');
        },
        ROOM_MS,
    );

    it("TEMPLATE-34: a plugin by game is counted file by file, for the app opens one game's file", async () => {
        const heavy = `for (let i = 0; i < 4_000_000; i++); ${describing('p', 'heavy')}`;
        const { dir, manifest } = byGamePlugin({ light: {}, heavy: { code: heavy } });
        kept(dir);
        const costs = loadCosts(await loadQuickJs(), dir, manifest);
        expect(costs.map(cost => cost.games.map(game => game.id))).toEqual([['light'], ['heavy']]);
        expect(costs.map(cost => loadCostProblem(cost) !== undefined)).toEqual([false, true]);
    }, 120_000);

    it('TEMPLATE-34: a file that cannot run is left to the core’s own checks', async () => {
        const { dir, manifest } = builtPlugin('throw new Error("broken");');
        expect(loadCosts(await loadQuickJs(), dir, manifest)).toEqual([]);
        fs.appendFileSync(path.join(dir, 'live.js'), ' ');
        expect((await validated(dir)).problems).toEqual([
            "refused: live.js doesn't match its hash",
        ]);
    });
});
