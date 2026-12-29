import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readInstallState, STATE_FILE } from './install-state.js';

let root = '';
beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-install-state-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const sha = 'a'.repeat(64);
const pendingWith = (name: string) => ({
    manifest: {
        id: 'demo',
        name,
        version: '1.1.0',
        sdkApi: 5,
        code: { file: 'live.js', sha256: sha },
        games: [{ id: 'g', title: 'Game' }],
    },
    bundle: { url: 'https://example.com/demo-1.1.0.zip', sha256: sha },
    wants: [],
});
const record = (pending: unknown) => ({
    version: '1.0.0',
    sha256: sha,
    permissions: [{ key: 'memory:g', label: 'Read Game' }],
    url: 'https://example.com/manifest.json',
    kind: 'manifest',
    autoUpdate: true,
    installedAt: 1,
    pending,
    checkError: null,
    failedSha256: null,
});
const write = (pending: unknown) =>
    fs.writeFileSync(
        path.join(root, STATE_FILE),
        JSON.stringify({ plugins: { demo: record(pending) }, hidden: ['n64'] }),
    );

describe('readInstallState', () => {
    it('PLUGINS-09: reads a record an older core saved with a kept version, which it drops, and no mark', () => {
        const older = { ...record(null), previous: null, skipVersion: '1.0.1' };
        fs.writeFileSync(
            path.join(root, STATE_FILE),
            JSON.stringify({ plugins: { demo: older }, hidden: [] }),
        );
        const read = readInstallState(root);
        expect(read.loading).toBeNull();
        expect(read.plugins.demo).not.toHaveProperty('previous');
        expect(read.plugins.demo).not.toHaveProperty('skipVersion');
    });

    it('keeps a pending update that still validates', () => {
        write(pendingWith('Demo'));
        expect(readInstallState(root).plugins.demo?.pending?.manifest.version).toBe('1.1.0');
    });

    /* decided 2026-12-14 (#32 review): an update an older core saved, whose manifest this core's
     * rules now refuse (a name that isn't one plain line), is forgotten; the rest still reads */
    it.each([['Demo\u202eplugin'], ['x'.repeat(81)], [' Demo']])(
        'SETTINGS-53: drops a pending update whose manifest no longer validates (name %j), reading the rest',
        name => {
            write(pendingWith(name));
            const state = readInstallState(root);
            expect(state.hidden).toEqual(['n64']);
            expect(state.plugins.demo).toMatchObject({ version: '1.0.0', pending: null });
        },
    );

    it('still counts a damaged record outside the pending update as damaged', () => {
        fs.writeFileSync(
            path.join(root, STATE_FILE),
            JSON.stringify({ plugins: { demo: { ...record(null), version: '1.x' } }, hidden: [] }),
        );
        expect(() => readInstallState(root)).toThrow(/is damaged/);
    });
});
