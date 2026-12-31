import { PLATFORMS } from '@mabelguide/sources';
import { guardNotNull } from '@mabelguide/sdk';
import type { DiscReport } from './common/disc-report.js';
import { imageOf } from './drive-consoles.js';
import { checkGameCubeDisc } from './gamecube/gamecube-disc-check.js';
import { checkPsxDisc } from './psx/psx-disc-check.js';

const DISC_CHECKS: ReadonlyMap<string, (file: string) => DiscReport> = new Map([
    ['psx', checkPsxDisc],
    ['gamecube', checkGameCubeDisc],
]);

/** `disc-check <disc>`: whether a copy is whole, and the sums to look up; exits 1 when it isn't whole. */
export function discCheck(file: string): number {
    const image = imageOf(file, PLATFORMS);
    const check = DISC_CHECKS.get(image.platform.id);
    guardNotNull(check, `drive can't check a ${image.platform.label} image's data`);
    const { facts, problems } = check(image.path);
    const verdict = problems.length
        ? problems.map(p => `WRONG: ${p}`)
        : ['nothing wrong found in the copy itself; look its sha1 up before pinning it'];
    process.stdout.write(`${[`build id: ${image.buildId}`, ...facts, ...verdict].join('\n')}\n`);
    return problems.length ? 1 : 0;
}
