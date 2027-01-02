import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { Sha1Schema } from '@mabelguide/sdk';
import { monotonicMs, type ConsoleImage } from '@mabelguide/sources';
import { replaceFile } from '../config/replace-file.js';

/*
 * The sha1s of the game images emulators run (SETTINGS-49), hashed off the hot path: the first
 * look at an image starts a streamed hash and says `hashing`, and the scan that asks again once
 * it's done gets the answer. Each is kept by the file's path, size, modification time and status
 * change time (ctime, which nothing but the kernel sets: a file copied over with its mtime kept
 * still differs), in memory and in a file, so a relaunch (a new launch wrapper process) doesn't
 * hash a 700 MB disc again. A screen and the journal name the file by its own name, never its path.
 */

export type ImageSha1 =
    { state: 'hashing' } | { state: 'hashed'; sha1: string } | { state: 'failed'; reason: string };

interface Stamp {
    size: number;
    mtimeMs: number;
    ctimeMs: number;
}

const SavedSchema = z
    .object({
        version: z.literal(1),
        images: z.array(
            z
                .object({
                    path: z.string(),
                    size: z.number().int().nonnegative(),
                    mtimeMs: z.number(),
                    ctimeMs: z.number(),
                    sha1: Sha1Schema,
                })
                .strict(),
        ),
    })
    .strict();
type Saved = z.infer<typeof SavedSchema>;

/** How many images the file remembers: the most recently hashed. */
export const MAX_SAVED_IMAGES = 256;

/** How long a failed read is kept before the file is read again: a share or drive that dropped
 * out for a moment comes back, and a big image isn't read in full on every look. */
export const UNHASHABLE_RETRY_MS = 60_000;

/* the files' stamp as one: their sizes added, their latest times (a file replaced or written
 * gets a new ctime, so any change moves the latest) */
function stampOf(files: readonly string[]): Stamp {
    const stats = files.map(f => fs.statSync(f));
    return {
        size: stats.reduce((sum, s) => sum + s.size, 0),
        mtimeMs: Math.max(...stats.map(s => s.mtimeMs)),
        ctimeMs: Math.max(...stats.map(s => s.ctimeMs)),
    };
}

const keyOf = (filePath: string, stamp: Stamp) =>
    `${filePath}\0${stamp.size}\0${stamp.mtimeMs}\0${stamp.ctimeMs}`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
/* a path as a screen names it: under the home folder as ~/…, else its last part */
const shownPath = (filePath: string) => {
    const home = os.homedir();
    return filePath.startsWith(`${home}/`)
        ? `~${filePath.slice(home.length)}`
        : path.basename(filePath);
};

export interface ImageHashesOptions {
    /** where hashes outlive the process (the daemon's data folder); null keeps them in memory */
    file: string | null;
    /** a hash that couldn't be saved: still used, hashed again by the next process */
    log: (line: string) => void;
    /** the monotonic clock in ms (a test steps it); the real one when absent */
    now?: () => number;
}

export class ImageHashes {
    private readonly known = new Map<string, ImageSha1>();
    private readonly failureSaid = new Set<string>();
    private readonly failedAt = new Map<string, number>();

    constructor(private readonly opts: ImageHashesOptions) {}

    /** The image's sha1, or `hashing` while it is read, or why it can't be had. Never throws: a
     * throw would read as "not a game" to the process scan. A hash that failed is said once and
     * remembered in memory (never saved) for a minute, or until the file changes. */
    sha1Of(image: Pick<ConsoleImage, 'path' | 'otherFiles' | 'sha1'>): ImageSha1 {
        let stamp: Stamp;
        try {
            stamp = stampOf([image.path, ...(image.otherFiles ?? [])]);
        } catch (e) {
            /* Recovered: a file that cannot be stamped is recorded as a failed hash with its
             * message */
            return this.failed(image.path, messageOf(e));
        }
        const key = keyOf(image.path, stamp);
        const known = this.known.get(key);
        /* a failed hash stays here for a minute, so a big image isn't read in full on every
         * look; a changed file has another key and is tried again at once */
        if (known && !this.retryDue(key, known)) return known;
        const saved = this.savedSha1(key);
        /* a damaged file is said each time, until it's deleted */
        if (saved.state === 'failed') return saved;
        this.known.set(key, saved);
        if (saved.state === 'hashing') {
            /* a sha1() that throws at once fails like one that rejects */
            Promise.resolve()
                .then(() => image.sha1())
                .then(
                    sha1 => {
                        this.known.set(key, { state: 'hashed', sha1 });
                        this.save(image.path, stamp, sha1);
                    },
                    (e: unknown) => {
                        this.known.set(key, this.failed(image.path, messageOf(e)));
                        this.failedAt.set(key, this.now());
                    },
                );
        }
        return saved;
    }

    private now(): number {
        return (this.opts.now ?? monotonicMs)();
    }

    /* whether a remembered failure is old enough to read the file again */
    private retryDue(key: string, known: ImageSha1): boolean {
        if (known.state !== 'failed') return false;
        const at = this.failedAt.get(key);
        return at !== undefined && this.now() - at >= UNHASHABLE_RETRY_MS;
    }

    /* why `filePath` can't be hashed: said once per file to the journal, by its base name with
     * control characters taken out (a file's name is not ours to write as it stands), and by
     * its name on screens */
    private failed(filePath: string, detail: string): ImageSha1 {
        if (!this.failureSaid.has(filePath)) {
            this.failureSaid.add(filePath);
            const base = path.basename(filePath);
            const line = `[images] ${base} couldn't be hashed: ${detail.split(filePath).join(base)}`;
            this.opts.log(line.replace(/\p{Cc}/gu, '?'));
        }
        const shown = shownPath(filePath);
        return {
            state: 'failed',
            reason: `${shown} couldn't be hashed: ${detail.split(filePath).join(shown)}`,
        };
    }

    /* the saved hash for `key`; `hashing` when there is none, so the caller starts one */
    private savedSha1(key: string): ImageSha1 {
        const saved = this.readSaved();
        if (typeof saved === 'string') return { state: 'failed', reason: saved };
        const hit = saved.images.find(i => keyOf(i.path, i) === key);
        return hit ? { state: 'hashed', sha1: hit.sha1 } : { state: 'hashing' };
    }

    /* the file's hashes; none before the first is saved; why not, when it's damaged */
    private readSaved(): Saved | string {
        const { file } = this.opts;
        if (file === null) return { version: 1, images: [] };
        let text: string;
        try {
            text = fs.readFileSync(file, 'utf8');
        } catch (e) {
            /* Recovered: a missing file is an empty store; any other read failure is returned as
             * a problem text */
            if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
                return { version: 1, images: [] };
            return `the image hashes in ${shownPath(file)} can't be read: ${messageOf(e).split(file).join(shownPath(file))}`;
        }
        try {
            return SavedSchema.parse(JSON.parse(text));
        } catch (e) {
            /* Recovered: a damaged store is logged and returned as a problem text telling the
             * player to delete it and hash again */
            this.opts.log(`[images] ${file} is damaged: ${messageOf(e)}`);
            return `the image hashes in ${shownPath(file)} are damaged (delete the file to hash again)`;
        }
    }

    private save(filePath: string, stamp: Stamp, sha1: string): void {
        const { file } = this.opts;
        if (file === null) return;
        try {
            const saved = this.readSaved();
            /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed string's own field; a guard() closure can't narrow it */
            if (typeof saved === 'string') throw new Error(saved);
            const images = [
                ...saved.images.filter(i => i.path !== filePath),
                { path: filePath, ...stamp, sha1 },
            ].slice(-MAX_SAVED_IMAGES);
            fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
            const temp = `${file}.${process.pid}.tmp`;
            fs.writeFileSync(temp, `${JSON.stringify({ version: 1, images })}\n`, { mode: 0o600 });
            replaceFile(temp, file);
        } catch (e) {
            /* Recovered: a sha1 that could not be saved is logged; it is hashed again next time,
             * so nothing is lost */
            const base = path.basename(filePath).replace(/\p{Cc}/gu, '?');
            this.opts.log(`[images] ${base}'s sha1 wasn't saved: ${messageOf(e)}`);
        }
    }
}
