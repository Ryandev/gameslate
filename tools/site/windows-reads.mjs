/*
 * What the app reads on Windows, taken from the app's own code, so the site can't say more than it
 * does (docs/specs/site.md, SITE-11): PlayStation games only while the emulator reader may read,
 * which it may not until it asks the first-time question (SETTINGS-120, #1027).
 */
import path from 'node:path';
import { loadTs } from './bundle.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** The app's answer. A decision that moved, or lost its answer, stops the build and says so. */
export async function readsEmulatorsOnWindows(
    file = path.join(ROOT, 'packages/daemon/src/attach/consent-decision.ts'),
) {
    const { emulatorReadersAsk } = await loadTs(`export * from ${JSON.stringify(file)};`);
    const answer = typeof emulatorReadersAsk === 'function' ? emulatorReadersAsk() : undefined;
    if (typeof answer !== 'boolean')
        throw new Error(
            `${path.relative(ROOT, file)} has no emulatorReadersAsk() that answers yes or no: what does Windows read now?`,
        );
    return answer;
}
