import { readN64LogKey, readZipEntries } from './bk2.js';
import {
    STICK_PUSH,
    isStickPush,
    pressHold,
    type Press,
    type Quiet,
    type StickPush,
} from './boot-steps.js';
import { LOG_BUTTONS, storedZip } from './m64-bk2.js';

/*
 * `--press` and recipes on a TAS replay (`drive tas --emulator bizhawk`): buttons held on top of
 * the movie's own input at set frames, so a run that poked an item count can open the pause menu
 * and show its name (docs/emulator-driving.md, "Poke and watch"). Like pokes, presses are planned
 * before the run and followed blind; the screenshots are read only afterwards. A press changes
 * the game's course, so a pressed run files as a poked one does (poke.ts).
 *
 * The presses are written into a copy of the movie's input log, not sent from the script:
 * BizHawk 2.9.1 plays a movie's log over whatever `joypad.set` sends (tried 2026-12-08:
 * `joypad.get()` showed P1 Start held, the game never saw it), and switching the movie to
 * read-write from Lua leaves it playing. A copy keeps BizHawk's states in step with the movie,
 * so a pressed run resumes past its presses like any other.
 */

type LogKey = ReturnType<typeof readN64LogKey>;

/*
 * A stick push moves one axis of player 1's stick to STICK_PUSH, and clears that axis's old
 * BizHawk (1.x) stick-as-button columns, which would override it (bk2.ts).
 */
const STICK_AXES: Readonly<
    Record<StickPush, { axis: 'x' | 'y'; value: number; buttons: readonly string[] }>
> = {
    'Stick Up': { axis: 'y', value: STICK_PUSH, buttons: ['A Up', 'A Down'] },
    'Stick Down': { axis: 'y', value: -STICK_PUSH, buttons: ['A Up', 'A Down'] },
    'Stick Left': { axis: 'x', value: -STICK_PUSH, buttons: ['A Left', 'A Right'] },
    'Stick Right': { axis: 'x', value: STICK_PUSH, buttons: ['A Left', 'A Right'] },
};

/* player 1's fields of an input line: the stick's two and the button flags */
function splitLine(line: string): { parts: string[]; fields: string[] } {
    const parts = line.split('|');
    return { parts, fields: (parts[2] ?? '').split(',') };
}
const joinLine = (parts: string[], fields: readonly string[]) =>
    [...parts.slice(0, 2), fields.join(','), ...parts.slice(3)].join('|');

const setFlag = (flags: string, at: number, to: string) =>
    flags.slice(0, at) + to + flags.slice(at + 1);

/* where a button's flag sits on a line */
function buttonColumn(button: string, key: LogKey): number {
    const at = key.buttonNames.indexOf(button);
    if (at < 0) throw new Error(`the movie's input log has no P1 ${button} column`);
    return at;
}

/* one input line with `press` added to player 1's group */
function pressLine(line: string, press: Press, key: LogKey): string {
    const { parts, fields } = splitLine(line);
    if (isStickPush(press.button)) {
        const stick = STICK_AXES[press.button];
        const at = stick.axis === 'x' ? key.xField : key.yField;
        fields[at] = String(stick.value).padStart(fields[at]?.length ?? 0);
        for (const b of stick.buttons) {
            const col = key.buttonNames.indexOf(b);
            if (col >= 0) fields[2] = setFlag(fields[2] ?? '', col, '.');
        }
        return joinLine(parts, fields);
    }
    const mnemonic = LOG_BUTTONS.find(b => b.button === press.button)?.mnemonic;
    if (mnemonic === undefined) throw new Error(`${press.button} has no input-log mnemonic`);
    fields[2] = setFlag(fields[2] ?? '', buttonColumn(press.button, key), mnemonic);
    return joinLine(parts, fields);
}

/* whether a line already holds `button` (a stick push is never already held: it sets a value) */
function holds(line: string | undefined, button: string, key: LogKey): boolean {
    if (line === undefined || isStickPush(button)) return false;
    const flags = splitLine(line).fields[2] ?? '';
    return (flags[buttonColumn(button, key)] ?? '.') !== '.';
}

/* one input line with player 1's pad at rest: the stick centred, nothing pressed */
function quietLine(line: string): string {
    const [lead = '', system = '', p1 = '', ...rest] = line.split('|');
    const fields = p1.split(',');
    const rested = fields.map((f, i) => (i < 2 ? '0'.padStart(f.length) : '.'.repeat(f.length)));
    return [lead, system, rested.join(','), ...rest].join('|');
}

/**
 * A copy of the `.bk2` with player 1's pad at rest over each quiet window, then each press held on top of the movie's input from its frame (input
 * line n plays frame n+1, so the snapshot of a press's own frame is taken before it).
 */
export function pressedMovie(
    zip: Buffer,
    presses: readonly Press[],
    quiets: readonly Quiet[] = [],
): Buffer {
    const files = readZipEntries(zip);
    const log = files.get('Input Log.txt');
    if (!log) throw new Error('the movie has no Input Log.txt');
    const lines = log.toString('utf8').split(/(?<=\n)/);
    const key = readN64LogKey(lines);
    const frameLines = lines.flatMap((l, i) => (l.startsWith('|') ? [i] : []));
    const edit = (frame: number, change: (line: string) => string, what: string) => {
        const at = frameLines[frame];
        const line = at === undefined ? undefined : lines[at];
        if (at === undefined || line === undefined)
            throw new Error(`${what} runs past the movie's ${frameLines.length} frames`);
        const end = /\r?\n$/.exec(line)?.[0] ?? '';
        lines[at] = change(line.slice(0, line.length - end.length)) + end;
    };
    for (const q of quiets)
        for (let f = q.frame; f <= q.through; f++)
            edit(f, quietLine, `the quiet window ${q.frame}-${q.through}`);
    /* a button the movie already holds on the press's frame, or the one before, isn't pressed by it */
    for (const p of presses)
        for (const f of [p.frame - 1, p.frame])
            if (holds(lines[frameLines[f] ?? -1], p.button, key))
                throw new Error(
                    `the movie already holds ${p.button} at frame ${f}: a press of it at ${p.frame} would change nothing (quiet the frames before it, or press elsewhere)`,
                );
    for (const p of presses)
        for (let f = p.frame; f < p.frame + pressHold(p); f++)
            edit(f, l => pressLine(l, p, key), `the press of ${p.button} at ${p.frame}`);
    files.set('Input Log.txt', Buffer.from(lines.join('')));
    return storedZip([...files]);
}
