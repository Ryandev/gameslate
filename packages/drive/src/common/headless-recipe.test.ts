import { describe, expect, it } from 'vitest';
import {
    DEFAULT_HOLD_MS,
    parseHeadlessRecipe,
    runHeadlessRecipe,
    type RecipeActions,
} from './headless-recipe.js';
import { parseStepsFile, parseStepsFlag } from './steps.js';

const parse = (text: string, emulator = 'rpcs3') =>
    parseHeadlessRecipe(parseStepsFile(text, 'r.steps'), emulator, {});

describe('parseHeadlessRecipe', () => {
    it.each([
        ['wait 30s', { kind: 'wait', ms: 30_000 }],
        ['wait 0.5s', { kind: 'wait', ms: 500 }],
        ['wait 250ms', { kind: 'wait', ms: 250 }],
        ['wait 1.1s', { kind: 'wait', ms: 1100 }],
        ['Cross 2.3s', { kind: 'press', button: 'Cross', key: 'x', holdMs: 2300 }],
        ['Cross', { kind: 'press', button: 'Cross', key: 'x', holdMs: DEFAULT_HOLD_MS }],
        ['Cross 0.5s', { kind: 'press', button: 'Cross', key: 'x', holdMs: 500 }],
        ['PS Button 80ms', { kind: 'press', button: 'PS Button', key: 'BackSpace', holdMs: 80 }],
        ['shot title-screen', { kind: 'shot', label: 'title-screen' }],
    ])('reads "%s"', (text, step) => {
        expect(parse(text)).toEqual([{ ...step, where: 'r.steps:1' }]);
    });

    it('takes the file format of the emulator recipes: comments, commas, blank lines', () => {
        const steps = parse(
            "# Demon's Souls: boot to the title\nwait 40s   # the notice\n\nCross, wait 10s\nshot title\n",
        );
        expect(steps.map(s => [s.kind, s.where])).toEqual([
            ['wait', 'r.steps:2'],
            ['press', 'r.steps:4'],
            ['wait', 'r.steps:4'],
            ['shot', 'r.steps:5'],
        ]);
    });

    it.each([
        ['wait 10', /isn't a wait/],
        ['wait 0s', /isn't a wait/],
        ['wait 0.0001s', /isn't a wait/],
        ['wait 1.5ms', /isn't a wait/],
        ['wait 1s 2s', /isn't a wait/],
        ['Start', null],
        ['A', /r.steps:1: "A" isn't a step .*isn't a button of rpcs3/],
        ['Cross 10', /isn't a step/],
        ['shot', /isn't shot <label>/],
        ['shot ../escape', /a label is letters, digits and dashes/],
        ['shot a b', /isn't shot <label>/],
    ])('"%s" is %s', (text, error) => {
        if (error === null) expect(() => parse(text)).not.toThrow();
        else expect(() => parse(text)).toThrow(error);
    });

    it("checks buttons against the emulator's own pad", () => {
        expect(() => parse('Start, A', 'retroarch:dolphin')).not.toThrow();
        expect(parse('Stick Left 0.3s', 'retroarch:dolphin')).toEqual([
            {
                kind: 'press',
                button: 'Stick Left',
                key: 'pad:LSTICK:-1,0',
                holdMs: 300,
                where: 'r.steps:1',
            },
        ]);
        expect(() => parse('Cross', 'retroarch:dolphin')).toThrow(
            /isn't a button of retroarch:dolphin/,
        );
    });

    it('refuses an empty recipe and a label used twice', () => {
        expect(() => parse('# nothing\n')).toThrow(/no steps/);
        expect(() => parse('shot a\nshot a')).toThrow(/"a" is used twice/);
    });
});

/* a clock that moves only when the run waits or holds a button */
function fakeRun() {
    let clock = 1_000_000;
    const calls: string[] = [];
    const actions: RecipeActions = {
        press: (key, holdMs) => {
            calls.push(`${clock - 1_000_000} press ${key} ${holdMs}`);
            clock += holdMs;
            return Promise.resolve();
        },
        shot: file => {
            calls.push(`${clock - 1_000_000} shot ${file}`);
            return Promise.resolve();
        },
        sleep: ms => {
            clock += ms;
            return Promise.resolve();
        },
        now: () => clock,
        log: line => calls.push(`log ${line}`),
    };
    return { actions, calls };
}

describe('runHeadlessRecipe', () => {
    it('counts each wait from the end of the step before, and names shots by step', async () => {
        const { actions, calls } = fakeRun();
        const steps = parse('wait 40s\nCross 0.5s\nwait 10s\nshot title\nStart 200ms\nshot next');
        await runHeadlessRecipe(steps, '/run', actions);
        expect(calls).toEqual([
            'log +40.0s press Cross (500 ms)',
            '40000 press x 500',
            'log +50.5s shot 04-title.png',
            '50500 shot /run/04-title.png',
            'log +50.5s press Start (200 ms)',
            '50500 press Return 200',
            `log +50.7s shot 06-next.png`,
            '50700 shot /run/06-next.png',
            'log +50.7s done',
        ]);
    });

    it('stops at the first step that fails', async () => {
        const { actions, calls } = fakeRun();
        actions.shot = () => Promise.reject(new Error('no screenshot'));
        const steps = parseHeadlessRecipe(parseStepsFlag('shot a, Cross'), 'rpcs3', {});
        await expect(runHeadlessRecipe(steps, '/run', actions)).rejects.toThrow('no screenshot');
        expect(calls.some(c => c.includes('press x'))).toBe(false);
    });
});
