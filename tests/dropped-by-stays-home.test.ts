import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * ITEMS-95: an item's "Dropped by" line (the entry's `droppedBy` sentence, the enemy notes' drops
 * and their `itemId`) goes nowhere but the screen: nothing that builds the chat prompt, talks to
 * the AI or leaves the PC reads them. The prompt builder takes no actor notes and uses no
 * `droppedBy`, so a prompt test over its input proves nothing; this scans the code that could.
 *
 * Scans tracked and new files alike (`testing.md` "Policy scans").
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const SCANNED = /^packages\/(web\/src\/(prompt|chat|ai)|daemon\/src\/(ai|chat|llm))\/.*\.tsx?$/;
const TEST = /\.test\.tsx?$/;
const READS = /\bdroppedBy\b|\.drops\b|\bdrops\s*\?\.|\.itemId\b/;

/** The lines of the scanned files that read what the line shows, as `file:line`. */
export function readsOfDroppedBy(root: string): string[] {
    const git = (...args: string[]) => {
        const env = Object.fromEntries(
            Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
        );
        return execFileSync('git', args, { cwd: root, encoding: 'utf8', env });
    };
    const files = git('ls-files', '--cached', '--others', '--exclude-standard')
        .split('\n')
        .filter(f => SCANNED.test(f) && !TEST.test(f));
    return files.flatMap(f =>
        fs
            .readFileSync(path.join(root, f), 'utf8')
            .split('\n')
            .flatMap((line, i) => (READS.test(line) ? [`${f}:${i + 1}`] : [])),
    );
}

describe('ITEMS-95: what an item card says of its drops is not sent anywhere', () => {
    it("ITEMS-95: no chat, prompt or AI code reads droppedBy, an actor note's drops or their itemId", () => {
        expect(readsOfDroppedBy(ROOT)).toEqual([]);
    });

    it('ITEMS-95: the scan sees a new, uncommitted file that reads it', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dropped-by-'));
        try {
            const env = Object.fromEntries(
                Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
            );
            execFileSync('git', ['init', '-q'], { cwd: dir, env });
            fs.mkdirSync(path.join(dir, 'packages/web/src/prompt'), { recursive: true });
            fs.writeFileSync(
                path.join(dir, 'packages/web/src/prompt/leak.ts'),
                'export const x = (e: { droppedBy?: string }) => e.droppedBy;\n',
            );
            fs.writeFileSync(
                path.join(dir, 'packages/web/src/prompt/ok.ts'),
                'export const y = 1;\n',
            );
            expect(readsOfDroppedBy(dir)).toEqual(['packages/web/src/prompt/leak.ts:1']);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
