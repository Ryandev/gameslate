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
const ROWS = `Array.from({ length: 185 }, (_, i) => ({ id: 'row-' + i, title: 'Row ' + i, rows: [{ label: 'Use', detail: 'None', revealWhen: when(i) }] }))`;
const COPIED = `${LONG_CONDITION} const when = () => told(); return ${ROWS};`;
const NAMED = `${LONG_CONDITION} conditions.told = told(); const when = () => ({ ref: 'told' }); return ${ROWS};`;

const costOf = async ({ dir, manifest }: ReturnType<typeof builtPlugin>) => {
    const { costs } = loadCosts(await loadQuickJs(), dir, manifest);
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
            const { problems } = await validated(built.dir);
            expect(problems[0]).toMatch(
                /^load: [\d,]+ of 250 steps, .*stops a plugin that takes 8 s/,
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
            expect(cost.cutShort).toBe('steps');
            expect(loadCostProblem(cost)).toContain('2,501 of 250 steps, stopped there');
        },
        ROOM_MS,
    );

    it("TEMPLATE-34: a plugin by game is counted file by file, for the app opens one game's file", async () => {
        const heavy = `for (let i = 0; i < 4_000_000; i++); ${describing('p', 'heavy')}`;
        const { dir, manifest } = byGamePlugin({ light: {}, heavy: { code: heavy } });
        kept(dir);
        const { costs, unrunnable } = loadCosts(await loadQuickJs(), dir, manifest);
        expect(costs.map(cost => cost.game)).toEqual(['light', 'heavy']);
        expect(unrunnable).toEqual([]);
        const [light, heavyProblem] = costs.map(loadCostProblem);
        expect(light).toBeUndefined();
        /* the other games go on, so it never says that they go with it */
        expect(heavyProblem).toMatch(/^load of heavy: /);
        expect(heavyProblem).toContain("The plugin's other games aren't touched.");
        expect(heavyProblem).not.toContain('every game in it');
    }, 120_000);

    /* a game's file that describes its pack with `share` of the letters limit in a note of its own */
    const weighing = (pluginId: string, gameId: string, share: number) => ({
        code: `globalThis.__gs = { describe: () => JSON.stringify({ id: '${pluginId}', sources: [${JSON.stringify(source(gameId))}], packs: [{ ...${JSON.stringify(pack(gameId))}, note: 'x'.repeat(${Math.round(LOAD_LIMITS.letters * share)}) }] }) };`,
    });

    it(
        'GAMECODE-24: many games each below the limit pass, though their letters together are over it',
        async () => {
            const games = Object.fromEntries(
                ['one', 'two', 'three'].map(id => [id, weighing('p', id, 0.6)]),
            );
            const { dir, manifest } = byGamePlugin(games);
            kept(dir);
            const { costs } = loadCosts(await loadQuickJs(), dir, manifest);
            expect(costs.map(cost => cost.game)).toEqual(['one', 'two', 'three']);
            const total = costs.reduce((sum, cost) => sum + cost.letters, 0);
            expect(total).toBeGreaterThan(LOAD_LIMITS.letters);
            expect(costs.flatMap(cost => loadCostProblem(cost) ?? [])).toEqual([]);
        },
        ROOM_MS,
    );

    it(
        'GAMECODE-24: one game past the limit fails, naming it, and the games beside it do not',
        async () => {
            const { dir, manifest } = byGamePlugin({
                fine: weighing('p', 'fine', 0.6),
                heavy: weighing('p', 'heavy', 1.1),
                also: weighing('p', 'also', 0.6),
            });
            kept(dir);
            const { costs } = loadCosts(await loadQuickJs(), dir, manifest);
            const problems = costs.flatMap(cost => loadCostProblem(cost) ?? []);
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(/^load of heavy: .* of 4,000,000 letters/);
        },
        ROOM_MS,
    );

    it("TEMPLATE-34: a game's own file that cannot run is a problem led by its id, for no other check runs it", async () => {
        const broken = { code: 'throw new Error("no such table");' };
        const { dir, manifest } = byGamePlugin({ light: {}, broken });
        kept(dir);
        fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
        const { problems } = await validated(dir);
        expect(problems.filter(problem => problem.startsWith('light'))).toEqual([]);
        expect(problems[0]).toMatch(/^broken: its file can't be run: .*no such table$/);
    });

    it("TEMPLATE-34: a game's own file has 16 MB, as in the app, and a plugin's one file 32", async () => {
        const filling = "globalThis.held = 'x'.repeat(20 * 1024 * 1024);";
        const quickJs = await loadQuickJs();
        const one = builtPlugin(`${filling} return [];`);
        expect(loadCosts(quickJs, one.dir, one.manifest).costs[0]?.cutShort).toBeUndefined();
        const { dir, manifest } = byGamePlugin({
            full: { code: `${filling} ${describing('p', 'full')}` },
        });
        kept(dir);
        const { costs, unrunnable } = loadCosts(quickJs, dir, manifest);
        expect(costs).toMatchObject([{ game: 'full', cutShort: 'memory' }]);
        /* said once, as what it costs */
        expect(unrunnable).toEqual([]);
    });

    it('TEMPLATE-34: running out of memory is the load problem, not an error thrown at the author', async () => {
        const { dir } = builtPlugin("return 'x'.repeat(40 * 1024 * 1024);");
        const { problems } = await validated(dir);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^load: \d+ of 250 steps, out of memory there\./);
    });

    it(
        'TEMPLATE-34: a file that fails past the limit has both told, the load first',
        async () => {
            const spin = 'for (let i = 0; i < 4_000_000; i++);';
            const { dir } = builtPlugin(`${spin} throw new Error("broken");`);
            const { problems } = await validated(dir);
            expect(problems).toHaveLength(2);
            expect(problems[0]).toMatch(/^load: \d+ of 250 steps, failed there\./);
            expect(problems[1]).toMatch(/^refused: .*broken$/);
        },
        ROOM_MS,
    );

    it(
        'TEMPLATE-34: the other checks run beside a load problem, which stands first',
        async () => {
            const { dir } = builtPlugin(COPIED);
            const { problems, report } = await validated(dir);
            expect(problems[0]).toMatch(/^load: /);
            /* the made-up plugin has no maps */
            expect(problems.slice(1)).toContainEqual(expect.stringMatching(/^map: big has a map/));
            expect(report[0]).toContain('loads, with the problems below');
        },
        ROOM_MS,
    );

    it(
        'TEMPLATE-34: a load that the other checks give up on keeps its own problem alone',
        async () => {
            const { dir } = builtPlugin(COPIED);
            let clock = 0;
            /* a machine so busy that each look at the clock is a second later */
            const busy = () => (clock += 1000);
            const { problems } = await validatePlugin(dir, { log: () => {}, now: busy });
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(/^load: /);
        },
        ROOM_MS,
    );

    it('TEMPLATE-35: too many letters with few written again is too much data, not a search or a table', async () => {
        const rows = `return Array.from({ length: 4300 }, (_, i) => ({ id: 'row-' + i, text: String(i).repeat(1000 / String(i).length) }));`;
        const { dir } = builtPlugin(rows);
        const [problem = ''] = (await validated(dir)).problems;
        expect(problem).toMatch(/^load: \d+ of 250 steps, 4,\d{3},\d{3} of 4,000,000 letters/);
        expect(problem).toContain('there is too much data in one file: look at what big lists');
        expect(problem).not.toContain('a search or a table');
    });

    it("TEMPLATE-34: a plugin's one file that cannot run is left to the core's own checks", async () => {
        const { dir, manifest } = builtPlugin('throw new Error("broken");');
        expect(loadCosts(await loadQuickJs(), dir, manifest)).toEqual({
            costs: [],
            unrunnable: [],
        });
        fs.appendFileSync(path.join(dir, 'live.js'), ' ');
        expect((await validated(dir)).problems).toEqual([
            "refused: live.js doesn't match its hash",
        ]);
    });
});
