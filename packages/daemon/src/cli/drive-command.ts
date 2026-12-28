import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';

/* The developer tool is its own file beside the bundle, and player packages leave that file out
 * (docs/specs/principles.md, PRINCIPLES-14, #337). */
export const DRIVE_BUNDLE = 'gameslate-drive.mjs';

const DriveModule = z.object({
    runDrive: z.custom<(args: string[]) => Promise<number>>(v => typeof v === 'function'),
});

export type DriveCommand =
    | { kind: 'absent'; message: string }
    | { kind: 'found'; run: (args: string[]) => Promise<number> };

/* `dir` is where the running bundle sits. A missing file is the player build, an expected state;
 * a file that loads but isn't the tool is a broken build and throws. */
export async function findDriveCommand(dir: string): Promise<DriveCommand> {
    const file = path.join(dir, DRIVE_BUNDLE);
    if (!fs.existsSync(file)) {
        return {
            kind: 'absent',
            message:
                'gameslate drive is a developer tool and is not part of this build. ' +
                'Build the repository (yarn build) and run node dist/gameslate.mjs drive.',
        };
    }
    const loaded: unknown = await import(pathToFileURL(file).href);
    return { kind: 'found', run: DriveModule.parse(loaded).runDrive };
}

/* the `drive` subcommand's exit code; `bundleUrl` is the running bundle's `import.meta.url` */
export async function runDriveCommand(bundleUrl: string, args: string[]): Promise<number> {
    const drive = await findDriveCommand(path.dirname(fileURLToPath(bundleUrl)));
    if (drive.kind === 'absent') {
        console.error(drive.message);
        return 1;
    }
    return drive.run(args);
}
