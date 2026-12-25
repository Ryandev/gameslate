import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DRIVE_BUNDLE, findDriveCommand, runDriveCommand } from './drive-command.js';

const dirs: string[] = [];
function tempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-drive-'));
    dirs.push(dir);
    return dir;
}
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('findDriveCommand', () => {
    it('PRINCIPLES-14: a build without the drive file says it is a developer tool', async () => {
        const found = await findDriveCommand(tempDir());
        expect(found).toEqual({
            kind: 'absent',
            message: expect.stringMatching(/developer tool.*not part/),
        });
    });

    it('PRINCIPLES-14: the subcommand exits 1 and says so when the file is absent', async () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const code = await runDriveCommand(pathToFileURL(path.join(tempDir(), 'x.mjs')).href, []);
        expect(code).toBe(1);
        expect(errors).toHaveBeenCalledWith(expect.stringMatching(/developer tool/));
        errors.mockRestore();
    });

    it('PRINCIPLES-14: a drive file beside the bundle is loaded and run', async () => {
        const dir = tempDir();
        fs.writeFileSync(
            path.join(dir, DRIVE_BUNDLE),
            'export const runDrive = async args => args.length;\n',
        );
        expect(await runDriveCommand(pathToFileURL(path.join(dir, 'x.mjs')).href, ['a', 'b'])).toBe(
            2,
        );
    });

    it('PRINCIPLES-15: a drive file without runDrive throws, not "absent"', async () => {
        const dir = tempDir();
        fs.writeFileSync(path.join(dir, DRIVE_BUNDLE), 'export const other = 1;\n');
        await expect(findDriveCommand(dir)).rejects.toThrow();
    });
});
