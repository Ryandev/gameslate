import fs from 'node:fs';
import { guard } from '@mabelguide/sdk';
import { z } from 'zod';

/*
 * What a game's reader says while a recipe runs: a file it writes a line of JSON to for each
 * sample, `{"state": {"phase": "in_stage", …}}`, or `"state": null` when it has none. Lines about
 * other things have no `state`. The reader is the program the game was started under
 * (`gs-game headless <name> --under <reader>`).
 */
const LineSchema = z.object({ state: z.object({ phase: z.string() }).nullish() });
const NEWLINE = 0x0a;

function phaseOf(line: string, file: string): string[] {
    let json: unknown;
    try {
        json = JSON.parse(line);
    } catch (e) {
        throw new Error(`${file}: a line isn't JSON: ${line.slice(0, 80)}`, { cause: e });
    }
    const { state } = LineSchema.parse(json);
    return state ? [state.phase] : [];
}

/** The part of `file` from byte `from` on. */
function readFrom(file: string, from: number): Buffer {
    const fd = fs.openSync(file, 'r');
    try {
        const { size } = fs.fstatSync(fd);
        guard(size >= from, () => `${file}: the log got shorter`);
        const bytes = Buffer.alloc(size - from);
        return bytes.subarray(0, fs.readSync(fd, bytes, 0, bytes.length, from));
    } finally {
        fs.closeSync(fd);
    }
}

/** Follows the log from now on: each call gives the phases of the whole lines written since the
 * call before. A line half written when it is opened belongs to before, and is left out. */
export function followPhases(file: string): () => string[] {
    const before = readFrom(file, 0);
    let at = before.length;
    let isInOldLine = before.length > 0 && before.at(-1) !== NEWLINE;
    return () => {
        const bytes = readFrom(file, at);
        const whole = bytes.subarray(0, bytes.lastIndexOf(NEWLINE) + 1);
        at += whole.length;
        const lines = whole.toString('utf8').split('\n').slice(0, -1);
        if (isInOldLine && lines.length > 0) {
            lines.shift();
            isInOldLine = false;
        }
        return lines.flatMap(line => phaseOf(line, file));
    };
}
