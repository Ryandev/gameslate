import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GameSlateDaemon } from './server.js';
import { BUILD_ID, wireAllowed } from './testing/consent.js';

/* WINGAME-08: a reader that holds a program's handle is told in the step the answer goes. */

let tmp = '';
beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-unread-'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('WINGAME-08: the daemon tells a reader when the desk takes an answer away', () => {
    it('WINGAME-08: forgetting the answer for a game being read calls every listener with that game', () => {
        const daemon = new GameSlateDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: path.join(tmp, 's.sock'),
            network: { saved: false, fixed: false },
        });
        wireAllowed(daemon, tmp);
        /* the emulator reader's and the PC-game reader's */
        const told: string[] = [];
        const second: string[] = [];
        daemon.onUnread(gameId => void told.push(gameId));
        daemon.onUnread(gameId => void second.push(gameId));
        daemon.consent.fromWrapper({ gameId: 'g', program: 'x', pid: 5, buildId: BUILD_ID });
        expect(told).toEqual([]);
        expect(daemon.consent.forget('demo', 'g')).toBeNull();
        expect(told).toEqual(['g']);
        expect(second).toEqual(['g']);
    });
});
