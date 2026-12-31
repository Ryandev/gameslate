import fs from 'node:fs';
import { PLATFORMS } from '@mabelguide/sources';
import { guard, guardNotNull } from '@mabelguide/sdk';
import type { DiscReport } from './common/disc-report.js';
import { withoutPath } from './common/without-path.js';
import { findImage } from './drive-consoles.js';
import { checkGameCubeDisc } from './gamecube/gamecube-disc-check.js';
import { checkPsxDisc } from './psx/psx-disc-check.js';

const DISC_CHECKS: ReadonlyMap<string, (file: string, otherFiles: number) => DiscReport> = new Map([
    ['psx', checkPsxDisc],
    ['gamecube', (file: string) => checkGameCubeDisc(file)],
]);

/* the files of a cue sheet beside the first, which hold the disc's sound tracks */
function otherFilesOf(file: string): number {
    if (!/\.cue$/i.test(file)) return 0;
    const files = fs.readFileSync(file, 'utf8').match(/^\s*FILE\s/gim) ?? [];
    return Math.max(0, files.length - 1);
}

function reportOf(file: string): { buildId: string; report: DiscReport } {
    const image = findImage(file, PLATFORMS);
    guard(image, "the disc isn't one drive can read");
    const check = DISC_CHECKS.get(image.platform.id);
    guardNotNull(check, `drive can't check a ${image.platform.label} image's data`);
    return { buildId: image.buildId, report: check(image.path, otherFilesOf(file)) };
}

/** `disc-check <disc>`: whether a copy is whole, its sha1 and the sums to look up; exits 1 when it isn't shown to be. */
export function discCheck(file: string): number {
    const { buildId, report } = withoutPath('the disc', () => reportOf(file));
    const { facts, sha1, wrong, notChecked, checked } = report;
    const passes = wrong.length === 0 && notChecked.length === 0;
    const lines = [
        `build id: ${buildId}`,
        ...(sha1 ? [`sha1 of this copy${passes ? ', the one to pin' : ''}: ${sha1}`] : []),
        ...facts,
        ...wrong.map(p => `WRONG: ${p}`),
        ...notChecked.map(p => `NOT CHECKED: ${p}`),
        passes ? checked : "this copy isn't shown to be whole",
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
    return passes ? 0 : 1;
}
