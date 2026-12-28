import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PluginManifest } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { posixHost } from '../game-folders/folder-host.js';
import { manifestOf } from '../testing/consent.js';
import { ConsentDesk, type Attach } from './consent-desk.js';
import { ReadingBlocks } from './reading-blocks.js';
import { ReadingConsents } from './reading-consents.js';

let dir = '';
beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-desk-nv-')));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const one = { id: 'b1', name: 'One' };
const two = { id: 'b2', name: 'Two' };
const three = { id: 'b3', name: 'Three' };
const manifest = (builds: { id: string; name: string }[]): PluginManifest =>
    manifestOf({ id: 'a', name: 'Plugin A', version: '0.7.0', builds });
const attach = (buildId: string, pid: number): Attach => ({
    gameId: 'g',
    program: 'g.elf',
    pid,
    buildId,
    started: 'through-gameslate',
});

function rigWith(first: PluginManifest) {
    const consents = new ReadingConsents(dir, () => {});
    const plugins = [{ manifest: first }];
    const desk = new ConsentDesk({
        consents,
        blocks: new ReadingBlocks(dir, () => {}),
        plugins: () => plugins,
        pc: () => ({
            home: dir,
            folders: [dir],
            steamLibraries: [],
            never: [],
            dropped: [],
            homePath: dir,
            host: posixHost,
            buildFoldersProblem: null,
        }),
        exePathOf: () => ({ kind: 'refused' }),
        log: () => {},
        say: () => {},
        readable: () => {},
        unreadable: () => {},
    });
    return { consents, plugins, desk };
}

/* the player allowed build one and refused build two; the plugin then lists a third */
function updatedAfterAllowAndNever() {
    const r = rigWith(manifest([one, two]));
    r.consents.record(
        { pluginId: 'a', gameId: 'g', builds: ['b1'], listed: ['b1', 'b2'], answer: 'allow' },
        false,
    );
    r.consents.record(
        { pluginId: 'a', gameId: 'g', builds: ['b2'], listed: ['b1', 'b2'], answer: 'never' },
        false,
    );
    r.plugins[0] = { manifest: manifest([one, two, three]) };
    r.desk.refresh();
    return r;
}
const updateId = (r: ReturnType<typeof rigWith>) =>
    `update:${r.desk.stateFor({ canChange: true }).paused[0]?.pauseId}`;
const kept = (): unknown =>
    z
        .object({ entries: z.array(z.unknown()) })
        .parse(JSON.parse(fs.readFileSync(path.join(dir, 'reading-consents.json'), 'utf8')))
        .entries;

describe("an update's answer and an earlier Never (SETTINGS-665)", () => {
    it('SETTINGS-665: Allow on the update keeps the Never of a build, and that build stays refused', () => {
        const r = updatedAfterAllowAndNever();
        expect(r.desk.answer(updateId(r), 'allow')).toBeNull();
        expect(kept()).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ answer: 'never', builds: ['b2'] }),
                expect.objectContaining({ answer: 'allow', builds: ['b1', 'b3'] }),
            ]),
        );
        expect(r.desk.attached(attach('b2', 10))).toEqual({ kind: 'refused', reason: 'never' });
        expect(r.desk.attached(attach('b3', 11))).toEqual({ kind: 'read' });
    });

    it("SETTINGS-665: the update's own Never still replaces every earlier answer for the game", () => {
        const r = updatedAfterAllowAndNever();
        expect(r.desk.answer(updateId(r), 'never')).toBeNull();
        expect(kept()).toEqual([expect.objectContaining({ answer: 'never' })]);
        expect(r.desk.attached(attach('b1', 12))).toEqual({ kind: 'refused', reason: 'never' });
    });
});
