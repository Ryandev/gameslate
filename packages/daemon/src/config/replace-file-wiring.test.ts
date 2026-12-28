import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(import.meta.dirname, '..');

/* every file that still replaces a file itself, and why it may. The player's yes and no stores
 * and the update files are left as they were (#918: no consent or update store changes). Each
 * names the store it writes and says in a sentence why that one never meets a page reading it. */
const LEFT_AS_THEY_WERE: Record<string, { store: string; why: string }> = {
    'attach/game-permissions.ts': {
        store: "the player's yes and no",
        why: "The player's yes and no for games is never sent to a page as a file.",
    },
    'attach/reading-blocks.ts': {
        store: "the player's no",
        why: "The player's no to reading a game is never sent to a page as a file.",
    },
    'attach/reading-consents.ts': {
        store: "the player's yes",
        why: "The player's yes to reading a game is never sent to a page as a file.",
    },
    'attach/legacy-mirror.ts': {
        store: "a copy of the player's yes and no",
        why: 'This copy is kept for an older GameSlate and is never sent to a page.',
    },
    'attach/file-snapshot.ts': {
        store: "a file of the game's own",
        why: 'It puts back a file of the game itself, which GameSlate never sends to a page.',
    },
    'game-folders/running-folders.ts': {
        store: "the player's yes to a running game's folder",
        why: "The player's yes to a running game's folder is never sent to a page as a file.",
    },
    'plugins/build-question.ts': {
        store: "the player's no to a build question",
        why: "The player's no to a build question is never sent to a page as a file.",
    },
    'plugins/file-grants.ts': {
        store: "the player's yes to a plugin's files",
        why: "The player's yes to a plugin's files is never sent to a page as a file.",
    },
    'pairing/store.ts': {
        store: 'the paired devices',
        why: 'The paired devices are a consent store and are never sent to a page as a file.',
    },
    'tls/certificate-store.ts': {
        store: 'the certificate files',
        why: 'The certificate files are written before any page connects, so none reads them.',
    },
    'updates/staged-build.ts': {
        store: 'the update files',
        why: 'The update files are staged for the next start and no page reads them.',
    },
    'updates/update-state.ts': {
        store: 'the update state',
        why: 'The update state is read by the daemon alone and no page is sent the file.',
    },
};

/* Every way a file is moved over another in Node: renameSync, `.rename(` (callback, promises and
 * `fs/promises`), and `cpSync` (a copy over the target). `copyFileSync` is left out on purpose: its
 * one use (player/player-store.ts) copies with COPYFILE_EXCL, which refuses to replace anything. */
const REPLACING_CALLS: readonly RegExp[] = [
    /\brenameSync\(/,
    /\bfs\.rename\(/,
    /\bfs\.promises\.rename\(/,
    /\bcpSync\(/,
    /\bfrom 'node:fs\/promises'/,
    /\bfrom 'fs\/promises'/,
];

function sources(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return sources(full);
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
    });
}

describe('the daemon replaces files through one door', () => {
    const callers = sources(SRC)
        .filter(file => {
            const text = fs.readFileSync(file, 'utf8');
            return REPLACING_CALLS.some(call => call.test(text));
        })
        .map(file => path.relative(SRC, file).split(path.sep).join('/'))
        .sort();

    it('ASSETS-64: only the replace and the files named above replace a file themselves', () => {
        expect(callers.filter(c => c !== 'config/replace-file.ts')).toEqual(
            Object.keys(LEFT_AS_THEY_WERE).sort(),
        );
    });

    it('ASSETS-64: each file left as it was names its store and says why in a sentence', () => {
        for (const [file, left] of Object.entries(LEFT_AS_THEY_WERE)) {
            expect(left.store.split(' ').length, file).toBeGreaterThanOrEqual(2);
            expect(left.why.split(' ').length, file).toBeGreaterThanOrEqual(6);
            expect(left.why, file).toMatch(/^[A-Z].*\.$/);
        }
    });

    it('ASSETS-64: the call patterns see each way of replacing a file', () => {
        const seen = [
            'fs.renameSync(a, b)',
            'fs.rename(a, b, done)',
            'fs.promises.rename(a, b)',
            'fs.cpSync(a, b)',
            "import { rename } from 'node:fs/promises'",
        ];
        for (const line of seen) {
            expect(
                REPLACING_CALLS.some(call => call.test(line)),
                line,
            ).toBe(true);
        }
    });
});
