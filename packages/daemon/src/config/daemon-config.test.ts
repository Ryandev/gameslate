import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type * as Sources from '@mabelguide/sources';
import { describe, expect, it, vi } from 'vitest';
import {
    loadOrCreateDaemonConfig,
    pluginUpdateChecksOnAt,
    saveLanAccess,
} from './daemon-config.js';

/* the daemon asks the current OS about the network: pinned to the OS the tests run on, or Linux
 * where there is none (a Mac, which Mabel doesn't support) */
vi.mock('@mabelguide/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return {
        ...actual,
        currentOs: () => actual.osFor(process.platform === 'win32' ? 'win32' : 'linux'),
    };
});

describe('loadOrCreateDaemonConfig: the first run', () => {
    it("TRAY-07: is the start that makes Mabel's settings; later starts aren't", () => {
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

describe('the plugin list switch in config.json', () => {
    it('PLUGINS-107: is on when the settings say nothing, and off only when they say so', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-config-list-'));
        try {
            const file = path.join(dir, 'config.json');
            const from = { configDir: dir, updatesStartOffFile: path.join(dir, 'start-off') };
            /* before the first start, and after it has saved everything else */
            expect(pluginUpdateChecksOnAt(from)).toBe(true);
            loadOrCreateDaemonConfig(dir);
            expect(pluginUpdateChecksOnAt(from)).toBe(true);
            fs.writeFileSync(file, '{"checkForPluginUpdates": false}');
            loadOrCreateDaemonConfig(dir);
            expect(pluginUpdateChecksOnAt(from)).toBe(false);
            fs.writeFileSync(file, '{"checkForPluginUpdates": true}');
            expect(pluginUpdateChecksOnAt(from)).toBe(true);
            fs.writeFileSync(file, '{"checkForPluginUpdates": "no"}');
            expect(() => loadOrCreateDaemonConfig(dir)).toThrow();
            expect(() => pluginUpdateChecksOnAt(from)).toThrow();
            /* read at each ask: a change made while Mabel runs counts at the next one */
            fs.writeFileSync(file, '{"checkForPluginUpdates": false}');
            expect(pluginUpdateChecksOnAt(from)).toBe(false);
            fs.rmSync(file);
            expect(pluginUpdateChecksOnAt(from)).toBe(true);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('LINUXINSTALL-73: starts off where the install said so, and a switch the player saved beats it both ways', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-config-start-off-'));
        try {
            const file = path.join(dir, 'config.json');
            const from = { configDir: dir, updatesStartOffFile: path.join(dir, 'start-off') };
            fs.writeFileSync(from.updatesStartOffFile, '');
            expect(pluginUpdateChecksOnAt(from)).toBe(false);
            /* the first start saves no answer of its own over it */
            expect(loadOrCreateDaemonConfig(dir).firstRun).toBe(true);
            expect(pluginUpdateChecksOnAt(from)).toBe(false);
            fs.writeFileSync(file, '{"checkForPluginUpdates": true}');
            expect(pluginUpdateChecksOnAt(from)).toBe(true);
            fs.rmSync(from.updatesStartOffFile);
            fs.writeFileSync(file, '{"checkForPluginUpdates": false}');
            expect(pluginUpdateChecksOnAt(from)).toBe(false);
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
