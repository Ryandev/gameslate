import { readN64LogKey, readZipEntries } from './bk2.js';
import { STICK_PUSH, pressHold, type Press, type Quiet } from './boot-steps.js';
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

/* a stick push moves one axis of player 1's stick to STICK_PUSH */
const STICK_AXES: Readonly<Record<string, { axis: 'x' | 'y'; value: number }>> = {
    'Stick Up': { axis: 'y', value: STICK_PUSH },
    'Stick Down': { axis: 'y', value: -STICK_PUSH },
    'Stick Left': { axis: 'x', value: -STICK_PUSH },
    'Stick Right': { axis: 'x', value: STICK_PUSH },
};

/* one input line with `press` added to player 1's group */
function pressLine(line: string, press: Press, key: ReturnType<typeof readN64LogKey>): string {
    const [lead = '', system = '', p1 = '', ...rest] = line.split('|');
    const fields = p1.split(',');
    const stick = STICK_AXES[press.button];
    if (stick) {
        const at = stick.axis === 'x' ? key.xField : key.yField;
        fields[at] = String(stick.value).padStart(fields[at]?.length ?? 0);
    } else {
        const at = key.buttonNames.indexOf(press.button);
        const mnemonic = LOG_BUTTONS.find(b => b.button === press.button)?.mnemonic;
        const flags = fields[2] ?? '';
        if (at < 0 || mnemonic === undefined)
            throw new Error(`the movie's input log has no P1 ${press.button} column`);
        fields[2] = flags.slice(0, at) + mnemonic + flags.slice(at + 1);
    }
    return [lead, system, fields.join(','), ...rest].join('|');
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
    for (const p of presses)
        for (let f = p.frame; f < p.frame + pressHold(p); f++)
            edit(f, l => pressLine(l, p, key), `the press of ${p.button} at ${p.frame}`);
    files.set('Input Log.txt', Buffer.from(lines.join('')));
    return storedZip([...files]);
}
