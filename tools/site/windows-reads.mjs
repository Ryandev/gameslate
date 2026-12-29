/*
 * What the app reads on Windows, taken from the app's own code, so the site can't say more than it
 * does (docs/specs/site.md, SITE-11): PlayStation games only while the emulator reader may read,
 * which it may only by asking the first-time question (SETTINGS-120, #1027).
 */
import path from 'node:path';
import { loadTs } from './bundle.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** Whether the app asks about a game in an emulator, and so may read it: its consent desk takes
 * the question from the emulator reader. A desk that moved stops the build and says so. */
export async function readsEmulatorsOnWindows(
    file = path.join(ROOT, 'packages/daemon/src/attach/consent-desk.ts'),
) {
    const { ConsentDesk } = await loadTs(`export * from ${JSON.stringify(file)};`);
    if (typeof ConsentDesk !== 'function')
        throw new Error(
            `${path.relative(ROOT, file)} has no ConsentDesk to ask: what does Windows read now?`,
        );
    return typeof ConsentDesk.prototype.fromEmulator === 'function';
}
