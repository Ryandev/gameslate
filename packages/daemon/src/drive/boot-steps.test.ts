import { describe, expect, it } from 'vitest';
import {
    STICK_PUSH,
    heldToPad,
    parseStepsFile,
    parseStepsFlag,
    stepsToPresses,
    type PadInput,
} from './boot-steps.js';

const HOLD = 4;
const presses = (flag: string) => stepsToPresses(parseStepsFlag(flag), HOLD);

describe('boot recipes', () => {
    it('times each step from the end of the one before: a wait adds its frames, a press its hold', () => {
        expect(presses('wait 10s, Start, wait 1s, C Down, wait 1s, A')).toEqual({
            presses: [
                { frame: 600, button: 'Start' },
                { frame: 664, button: 'C Down' },
                { frame: 728, button: 'A' },
            ],
            endFrame: 732,
        });
    });

    it('presses from frame 0 when the recipe opens with a button, and back to back without a wait', () => {
        expect(presses('A, B').presses).toEqual([
            { frame: 0, button: 'A' },
            { frame: 4, button: 'B' },
        ]);
    });

    it.each([
        ['wait 600f, A', 600],
        ['wait 0.5s, A', 30],
        ['wait 1.25s, A', 75],
        ['wait 0.1s, A', 6],
        ['wait   2s ,  A', 120],
        ['wait 1s, wait 1f, A', 61],
    ])('waits %j to frame %i', (flag, frame) => {
        expect(presses(flag).presses[0]?.frame).toBe(frame);
    });

    it.each([
        'DPad U',
        'DPad D',
        'DPad L',
        'DPad R',
        'C Up',
        'C Down',
        'C Left',
        'C Right',
        'Z',
        'L',
        'R',
        'Stick Up',
        'Stick Down',
        'Stick Left',
        'Stick Right',
    ])('takes the press %j as attract --press names it', button => {
        expect(presses(button).presses).toEqual([{ frame: 0, button }]);
    });

    it.each<[PadInput[], number, number, string[]]>([
        [[], 0, 0, []],
        [['Stick Up'], 0, STICK_PUSH, []],
        [['Stick Down'], 0, -STICK_PUSH, []],
        [['Stick Left'], -STICK_PUSH, 0, []],
        [['Stick Right'], STICK_PUSH, 0, []],
        [['Stick Down', 'A'], 0, -STICK_PUSH, ['A']],
        [['DPad D', 'Start'], 0, 0, ['DPad D', 'Start']],
    ])('holds %j as the stick at (%i, %i) and the buttons %j', (held, x, y, buttons) => {
        const pad = heldToPad(new Set(held));
        expect({ x: pad.x, y: pad.y, buttons: [...pad.buttons] }).toEqual({ x, y, buttons });
    });

    it.each([
        ['wait 0.01s, A', /isn't a whole number of frames/],
        ['wait 0s, A', /isn't a wait/],
        ['wait 0f, A', /isn't a wait/],
        ['wait 10, A', /isn't a wait/],
        ['wait -1s, A', /isn't a wait/],
        ['wait 10ms, A', /isn't a wait/],
        ['wait, A', /"wait" isn't a step/],
        ['Wait 1s, A', /"Wait 1s" isn't a step/],
        ['C-down', /"C-down" isn't a step/],
        ['start', /"start" isn't a step/],
        ['A,, B', /--steps step 2: "" isn't a step/],
        ['A+B', /"A\+B" isn't a step/],
    ])('refuses %j', (flag, error) => {
        expect(() => presses(flag)).toThrow(error);
    });

    it('refuses a recipe that presses nothing', () => {
        expect(() => presses('wait 10s')).toThrow(/presses nothing/);
    });

    it('reads a file a step a line, skipping comments and blank lines, and naming the line of a bad step', () => {
        const text = [
            '# Example Game (U): file 1 from power-on',
            '',
            'wait 10s   # the logos',
            'Start',
            'wait 1s, A  # two on a line',
            '\r',
        ].join('\n');
        expect(stepsToPresses(parseStepsFile(text, 'game.steps'), HOLD).presses).toEqual([
            { frame: 600, button: 'Start' },
            { frame: 664, button: 'A' },
        ]);
        expect(() =>
            stepsToPresses(parseStepsFile('wait 1s\n\nJump\n', 'game.steps'), HOLD),
        ).toThrow(/game\.steps:3: "Jump" isn't a step/);
    });
});
