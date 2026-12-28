import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(import.meta.dirname, '..');

/* every file that still calls `renameSync` itself, and why it may. The player's yes and no stores
 * and the update files are left as they were (#918: no consent or update store changes). */
const LEFT_AS_THEY_WERE: Record<string, string> = {
    'attach/game-permissions.ts': "the player's yes and no, never sent as a file",
    'attach/reading-blocks.ts': "the player's no, never sent as a file",
    'attach/reading-consents.ts': "the player's yes, never sent as a file",
    'attach/legacy-mirror.ts': "a copy of the player's yes and no for an older GameSlate",
    'attach/file-snapshot.ts': "puts back a file of the game's own; GameSlate never sends it",
    'game-folders/running-folders.ts': "the player's yes to a running game's folder",
    'plugins/build-question.ts': "the player's no to a build question",
    'plugins/file-grants.ts': "the player's yes to a plugin's files",
    'pairing/store.ts': 'the paired devices: a consent store',
    'tls/certificate-store.ts': 'the certificate files: written before any page connects',
    'updates/staged-build.ts': 'the update files',
    'updates/update-state.ts': 'the update state',
};

function sources(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return sources(full);
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
    });
}

describe('the daemon replaces files through one door', () => {
    const callers = sources(SRC)
        .filter(file => /\brenameSync\(/.test(fs.readFileSync(file, 'utf8')))
        .map(file => path.relative(SRC, file).split(path.sep).join('/'))
        .sort();

    it('ASSETS-64: only the replace and the files named above call renameSync themselves', () => {
        expect(callers.filter(c => c !== 'config/replace-file.ts')).toEqual(
            Object.keys(LEFT_AS_THEY_WERE).sort(),
        );
    });

    it('ASSETS-64: each file left as it was says why', () => {
        for (const why of Object.values(LEFT_AS_THEY_WERE)) expect(why.length).toBeGreaterThan(10);
    });
});
