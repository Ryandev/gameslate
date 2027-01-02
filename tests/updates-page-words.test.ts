import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFetch, type FakeRoute } from '../packages/daemon/src/testing/plugin-release.js';
import {
    newKey,
    publishRelease,
    signed,
    statementFile,
    testerRelease,
} from '../packages/daemon/src/testing/tester-release.js';
import { Updater } from '../packages/daemon/src/updates/updater.js';
import { mabelPart } from '../packages/web/src/connection/updates-mabel.js';

/*
 * What Settings → Updates says, in the page's own sentences, from the real updater's own answer
 * (docs/specs/updates.md, UPDATES-26, 43): each half passed its tests alone while the page told a
 * player that a build which had failed to install "installs once you stop playing".
 */

const DID_NOT_INSTALL = [
    "Mabel 2.4.0 didn't install. You still have 2.3.0.",
    "Close any window open in Mabel's folder, then try again.",
];
const PUT_BACK =
    "Mabel 2.4.0 didn't start, so Mabel 2.3.0 was put back. It won't install by itself again.";
const UNREACHABLE = "The check couldn't reach GitHub. It tries again later.";
const DISK = "The update couldn't be written to the disk.";
const TRY_AGAIN = 'Try again';

let appDir = '';
beforeEach(() => {
    appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-updates-words-'));
});
afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(appDir, { recursive: true, force: true });
});

function setup() {
    const updateDir = path.join(appDir, 'update');
    const [root, release] = [newKey(), newKey()];
    const routes = new Map<string, FakeRoute>();
    const net = fakeFetch(routes);
    const start = () =>
        new Updater({
            updateDir,
            installed: '2.3.0',
            rootKey: root.publicKey,
            floor: null,
            fetch: net.fetch,
            fetchZip: net.fetch,
            now: () => Date.parse('2027-01-02T12:00:00Z'),
            isGameRead: () => false,
            restart: () => {},
        });
    const publish = (version: string) => {
        const made = testerRelease(version);
        const statement = statementFile(1, release.publicKey);
        publishRelease(routes, made, {
            statement,
            statementSig: signed('statement', statement, root),
            manifestSig: signed('manifest', made.manifest, release),
        });
    };
    return { updateDir, start, publish, offline: () => routes.clear() };
}

/* the sentences, and the button beside Check now */
function page(updater: Updater) {
    const { sentences, primary } = mabelPart(updater.view());
    return { says: sentences.map(({ text }) => text), press: primary?.label ?? null };
}

/* 2.4.0 was handed over and the launcher couldn't move the folder: 2.3.0 starts again, 2.4.0 waits */
async function notInstalled(on: boolean) {
    const world = setup();
    world.publish('2.4.0');
    const before = world.start();
    before.setOn(on);
    await before.installNow();
    const updater = world.start();
    expect(page(updater)).toEqual({ says: DID_NOT_INSTALL, press: TRY_AGAIN });
    return { ...world, updater };
}

/* 2.4.0 was put in place, didn't start, and the launcher put 2.3.0 back */
async function putBack() {
    const world = setup();
    world.publish('2.4.0');
    const before = world.start();
    await before.installNow();
    fs.rmSync(path.join(world.updateDir, 'next'), { recursive: true, force: true });
    fs.writeFileSync(path.join(world.updateDir, 'put-back'), '');
    const updater = world.start();
    return { ...world, updater };
}

describe('UPDATES-43: the page after an install that failed', () => {
    it('with the switch off and a newer version found, offers that one and says nothing of the other', async () => {
        const { updater, publish } = await notInstalled(false);
        publish('2.4.1');
        await updater.checkNow();
        expect(page(updater)).toEqual({ says: ['Mabel 2.4.1 is available.'], press: 'Install' });
    });

    it.each([true, false])(
        'a refusal stands alone, whichever way the switch is (on: %s)',
        async on => {
            const { updater, publish } = await notInstalled(on);
            publish('2.2.0');
            await updater.checkNow();
            const { says, press } = page(updater);
            expect(says).toHaveLength(1);
            expect(says[0]).toMatch(/^Update refused: /);
            expect(press).toBeNull();
        },
    );

    it('Install on the newer one says that its download failed, until the next check', async () => {
        const { updater, publish, offline } = await notInstalled(false);
        publish('2.4.1');
        await updater.checkNow();
        offline();
        await updater.installNow();
        expect(page(updater)).toEqual({ says: [UNREACHABLE], press: null });
        publish('2.4.0');
        await updater.checkNow();
        expect(page(updater)).toEqual({ says: DID_NOT_INSTALL, press: TRY_AGAIN });
    });

    it('Try again on a disk that refuses says so, each time', async () => {
        const { updater } = await notInstalled(true);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(fs, 'renameSync').mockImplementation(() => {
            throw Object.assign(new Error('read-only'), { code: 'EROFS' });
        });
        for (const _press of [1, 2]) {
            await expect(updater.installNow()).rejects.toThrow('read-only');
            expect(page(updater)).toEqual({ says: [DISK], press: null });
        }
        vi.restoreAllMocks();
        await updater.checkNow().catch(() => {});
        expect(page(updater)).toEqual({ says: DID_NOT_INSTALL, press: TRY_AGAIN });
    });

    it('a check by itself that fails is said under it, and Try again stays', async () => {
        const { updater, offline } = await notInstalled(true);
        offline();
        await updater.checkNow();
        expect(page(updater)).toEqual({
            says: [...DID_NOT_INSTALL, UNREACHABLE],
            press: TRY_AGAIN,
        });
    });
});

describe('UPDATES-26: the page after a version put back', () => {
    it('offline and back again, still says it, with something to press', async () => {
        const { updater, publish, offline } = await putBack();
        expect(page(updater)).toEqual({ says: [PUT_BACK], press: TRY_AGAIN });
        offline();
        await updater.checkNow();
        expect(page(updater)).toEqual({ says: [PUT_BACK, UNREACHABLE], press: TRY_AGAIN });
        publish('2.4.0');
        await updater.checkNow();
        expect(page(updater)).toEqual({ says: [PUT_BACK], press: TRY_AGAIN });
    });

    it('looked for with the switch off, then switched on, still says it', async () => {
        const { updater } = await putBack();
        updater.setOn(false);
        await updater.checkNow();
        updater.setOn(true);
        await updater.checkNow();
        expect(page(updater)).toEqual({ says: [PUT_BACK], press: TRY_AGAIN });
    });
});
