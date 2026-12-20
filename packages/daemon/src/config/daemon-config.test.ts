import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type * as Sources from '@gameslate/sources';
import { describe, expect, it, vi } from 'vitest';
import { loadOrCreateDaemonConfig, saveLanAccess } from './daemon-config.js';

/* the daemon asks the current OS about the network: pinned to the OS the tests run on, or Linux
 * where there is none (a Mac, which GameSlate doesn't support) */
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return {
        ...actual,
        currentOs: () => actual.osFor(process.platform === 'win32' ? 'win32' : 'linux'),
    };
});

describe('loadOrCreateDaemonConfig: the first run', () => {
    it("TRAY-07: is the start that makes GameSlate's settings; later starts aren't", () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-tray-first-')), 'config');
        try {
            expect(loadOrCreateDaemonConfig(dir).firstRun).toBe(true);
            expect(loadOrCreateDaemonConfig(dir).firstRun).toBe(false);
        } finally {
            fs.rmSync(path.dirname(dir), { recursive: true, force: true });
        }
    });

    it('TRAY-07: settings that are there but broken throw, never taken for a first run', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-config-broken-'));
        try {
            fs.writeFileSync(path.join(dir, 'config.json'), '{"lastKnownIp": 7}');
            expect(() => loadOrCreateDaemonConfig(dir)).toThrow();
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('the network switch in config.json', () => {
    it('NETWORK-05: is saved beside the other settings and read back at the next start, keeping theirs', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-config-lan-'));
        try {
            const file = path.join(dir, 'config.json');
            fs.writeFileSync(file, '{"lastKnownIp": "10.0.0.5"}');
            saveLanAccess(dir, true);
            expect(loadOrCreateDaemonConfig(dir).config.lanAccess).toBe(true);
            const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
            expect(kept.lanAccess).toBe(true);
            expect(typeof kept.lastKnownIp).toBe('string');
            saveLanAccess(dir, false);
            expect(loadOrCreateDaemonConfig(dir).config.lanAccess).toBe(false);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
