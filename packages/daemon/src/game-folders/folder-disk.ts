import fs from 'node:fs';

/*
 * What the folder rule asks of the disk besides following a path (folder-host.ts): the entries of a
 * folder and what is at a path. One look at every game's folders asks the same few thousand things
 * some twenty times over (71,000 calls for 3,700 on the gaming PC, 2026-12-29), so a look can hold
 * each answer for as long as it lasts (`askedOnce`).
 */

export interface FolderDisk {
    /** the entries of folder `dir`; throws with Node's error code */
    entries(dir: string): readonly fs.Dirent[];
    /** what is at `p`, links followed, or undefined when nothing is; any other failure throws */
    stat(p: string): fs.Stats | undefined;
}

export const liveDisk: FolderDisk = {
    entries: dir => fs.readdirSync(dir, { withFileTypes: true }),
    stat: p => fs.statSync(p, { throwIfNoEntry: false }),
};

type Answer<T> = { value: T } | { failed: unknown };

/** `ask` with each answer held, a failure too: it is thrown again to whoever asks next. */
export function askedOnce<T>(ask: (p: string) => T): (p: string) => T {
    const held = new Map<string, Answer<T>>();
    const answerTo = (p: string): Answer<T> => {
        try {
            return { value: ask(p) };
        } catch (e) {
            /* Reported: held as the failure and thrown to every caller, as the disk would */
            return { failed: e };
        }
    };
    return p => {
        let answer = held.get(p);
        if (answer === undefined) {
            answer = answerTo(p);
            held.set(p, answer);
        }
        if ('failed' in answer) throw answer.failed;
        return answer.value;
    };
}

/** The disk as one look sees it: each folder and path asked for once. */
export const diskOnce = (disk: FolderDisk = liveDisk): FolderDisk => ({
    entries: askedOnce(dir => disk.entries(dir)),
    stat: askedOnce(p => disk.stat(p)),
});
