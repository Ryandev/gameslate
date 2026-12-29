import { describe, expect, it } from 'vitest';
import { pluginLogFor } from './plugin-log.js';

describe('what plugin loading says to a terminal (FIRSTRUN-24)', () => {
    const note =
        "[plugins] demo 1.0.0 wasn't tested with core 9.9.9 (tested: 1.0.0); it may not work";
    const other = '[plugins] refused demo 1.0.0: broken';

    it('FIRSTRUN-24: `run` keeps the game’s terminal free of the "wasn’t tested" note, but not of real problems', () => {
        const lines: string[] = [];
        const log = pluginLogFor('run', line => lines.push(line));
        log(note);
        log(other);
        expect(lines).toEqual([other]);
    });

    it('FIRSTRUN-24: every other command still says it', () => {
        const lines: string[] = [];
        pluginLogFor('daemon', line => lines.push(line))(note);
        expect(lines).toEqual([note]);
    });
});
