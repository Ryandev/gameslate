import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeFiles } from './scanned-files.js';

/* the policy scans read code by its name: one with no extension must not slip past them */
describe('codeFiles', () => {
    let dir = '';
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
        execFileSync('git', ['init', '-q'], { cwd: dir });
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('reads a new file with no extension, and one with an extension of code, not a note', () => {
        fs.mkdirSync(path.join(dir, 'deploy'));
        fs.writeFileSync(path.join(dir, 'deploy', 'run-me'), '#!/bin/sh\n');
        fs.writeFileSync(path.join(dir, 'a.ts'), '');
        fs.writeFileSync(path.join(dir, 'notes.md'), '');
        fs.writeFileSync(path.join(dir, 'skipped'), '');
        expect(codeFiles(dir, file => file === 'skipped').sort()).toEqual([
            'a.ts',
            'deploy/run-me',
        ]);
    });
});
