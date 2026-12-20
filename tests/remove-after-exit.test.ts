import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { REMOVE_AFTER_EXIT } from '../tools/remove-after-exit.mjs';

const TOOLS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../tools');
/* each removes a folder a program was run from (#103) */
const RUN_FROM = [
    'build-koffi.mjs',
    'package-windows-tester.mjs',
    'windows-exe.mjs',
    'windows-smoke.mjs',
    'windows-tray-steps.mjs',
];

describe('REMOVE_AFTER_EXIT (#103: Windows keeps a folder busy a moment after its program exits)', () => {
    it('has rmSync retry a busy folder for a while', () => {
        expect(REMOVE_AFTER_EXIT.maxRetries).toBeGreaterThanOrEqual(10);
        expect(REMOVE_AFTER_EXIT.retryDelay).toBeGreaterThanOrEqual(250);
        expect(REMOVE_AFTER_EXIT).toMatchObject({ recursive: true, force: true });
    });

    it('is what every tool that runs a program from a temp folder removes it with', () => {
        for (const file of RUN_FROM) {
            const source = fs.readFileSync(path.join(TOOLS, file), 'utf8');
            expect(source, file).toContain('REMOVE_AFTER_EXIT');
            expect(source, file).not.toMatch(/rmSync\([^)]*\{ recursive: true, force: true \}\)/);
        }
    });

    it("equals the options of packages/sources' windows-kernel32 test, so they can't drift", () => {
        const test = fs.readFileSync(
            path.join(TOOLS, '../packages/sources/src/os/windows/windows-kernel32.test.ts'),
            'utf8',
        );
        const declared = /const REMOVE_AFTER_EXIT = \{([^}]*)\}/.exec(test)?.[1] ?? '';
        const field = (name: string) => Number(new RegExp(`${name}: (\\d+)`).exec(declared)?.[1]);
        expect(field('maxRetries')).toBe(REMOVE_AFTER_EXIT.maxRetries);
        expect(field('retryDelay')).toBe(REMOVE_AFTER_EXIT.retryDelay);
    });
});
