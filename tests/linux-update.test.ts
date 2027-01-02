import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LinuxUpdater, type GameAnswer } from '../packages/daemon/src/updates/linux-updater.js';
import { LinuxResultSchema } from '@mabelguide/sdk';
import { publicKeyText } from '../tools/update-signing.mjs';
import {
    build,
    NODE_VERSION,
    newPc,
    NOW,
    read,
    rootKey,
    server,
    write,
    type Built,
} from './linux-install-rig.js';

/* Mabel updating itself on Linux, end to end but for systemd (docs/specs/linux-install.md, "Updating
 * itself"): an install made by the install line, then the daemon's own updater over a release the
 * release tools signed and packed, and that release's real installer. */

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/* GitHub and nodejs.org as the updater meets them */
const serving = (latest: Built) => (url: string) => {
    const name = url.slice(url.lastIndexOf('/') + 1);
    const body = url.startsWith(`https://nodejs.org/dist/${NODE_VERSION}/`)
        ? latest.nodeTarball
        : latest.downloads.get(name);
    return Promise.resolve(
        body === undefined
            ? new Response(null, { status: 404 })
            : new Response(new Uint8Array(body)),
    );
};

async function installed() {
    const first = build('1.2.3');
    server.publish(first);
    const pc = newPc(server);
    const run = await pc.run();
    expect(run.code, run.err).toBe(0);
    const dataDir = path.join(pc.home, '.local/share/mabel');
    const requestDir = path.join(pc.state, 'run');
    const said = { text: '' };
    const ask = async (latest: Built, request: string, game: GameAnswer = { reading: false }) => {
        write(path.join(requestDir, request), '');
        const fetch = serving(latest);
        await new LinuxUpdater({
            dataDir,
            requestDir,
            ownVersion: '1.2.3',
            rootKey: publicKeyText(rootKey),
            floor: null,
            now: () => NOW,
            fetch,
            fetchLarge: fetch,
            askGame: () => Promise.resolve(game),
            isSwitchOn: () => true,
            run: async (program, args) => {
                const line = [program, ...args].map(word => `'${word}'`).join(' ');
                const ended = await pc.run(
                    { MABEL_WAIT_SECONDS: '2' },
                    [],
                    `${line} < /dev/null\n`,
                );
                said.text += ended.out + ended.err;
                return ended.code;
            },
        }).run();
        const result = read(dataDir, 'update/result.json').toString();
        return LinuxResultSchema.parse(JSON.parse(result)).outcome;
    };
    return { pc, dataDir, ask, said };
}

it('LINUXINSTALL-58, 59, 60: a release newer than this Mabel, with files and a Node it never heard of, installs itself', async () => {
    const { pc, dataDir, ask, said } = await installed();
    const next = build('1.3.0', {
        packedAsReleased: true,
        newNode: true,
        tree: folder => write(path.join(folder, 'something-of-2030/new.bin'), 'x'),
    });
    expect(await ask(next, 'update-when-idle', { reading: true })).toEqual({
        kind: 'game-running',
        version: '1.3.0',
    });
    expect(read(dataDir, '.mabel-version').toString()).toBe('1.2.3\n');
    expect(await ask(next, 'update-when-idle'), said.text).toEqual({
        kind: 'installed',
        version: '1.3.0',
        from: '1.2.3',
    });
    expect(read(dataDir, 'mabel.mjs').toString()).toContain('fake daemon 1.3.0');
    expect(read(dataDir, 'node/.mabel-node-sha256').toString().trim()).toBe(next.nodeSha);
    expect(fs.existsSync(path.join(pc.state, 'active'))).toBe(true);
    expect(fs.readdirSync(path.join(dataDir, 'update')).sort()).toEqual([
        'result.json',
        'statement.json',
    ]);
    expect(await ask(next, 'update-now')).toEqual({ kind: 'up-to-date' });
});

it('LINUXINSTALL-57, 63: a release that doesn’t answer is put back, and the switch leaves it alone after that', async () => {
    const { pc, dataDir, ask, said } = await installed();
    const broken = build('1.3.0', { packedAsReleased: true, daemon: 'process.exit(1)\n' });
    expect(await ask(broken, 'update-now'), said.text).toEqual({
        kind: 'put-back',
        version: '1.3.0',
        why: 'no-answer',
    });
    expect(read(dataDir, 'mabel.mjs').toString()).toContain('fake daemon 1.2.3');
    expect(fs.existsSync(path.join(pc.state, 'active'))).toBe(true);
    expect(await ask(broken, 'update-when-idle')).toEqual({ kind: 'held', version: '1.3.0' });
});
