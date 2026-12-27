import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { osFor, startGivenOs } from '@gameslate/sources';
import { daemonNetwork } from './network-access.js';

/* SHELL-58 over the real parts: the switch `daemonNetwork` builds for the daemon reads the core's
 * list of Windows games it is given; a switch wired to a constant fails here. */

/* any host: the switch asks the OS what the PC is, which a Mac has no answer for */
beforeAll(() => void startGivenOs(osFor('linux')));

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/* only how many entries the list has matters to the switch */
const listed = (n: number): object[] => Array.from({ length: n }, () => ({}));

function networkWith(programs: readonly object[]) {
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-net-wiring-'));
    dirs.push(configDir);
    return daemonNetwork(
        {
            port: 0,
            configDir,
            network: { saved: false, fixed: false },
            startMdns: () => () => undefined,
            pcNames: () => Promise.resolve({ httpsName: 'pc.local', ip: '192.168.1.20' }),
        },
        { serve: () => undefined, mdnsFqdn: 'pc.local' },
        programs,
    );
}

describe('SHELL-58: the daemon’s switch says whether the core lists Windows games', () => {
    it.each([
        [0, false],
        [1, true],
    ])('a list of %i entries gives windowsGames: %s', (n, windowsGames) => {
        expect(networkWith(listed(n)).viewForPc().windowsGames).toBe(windowsGames);
    });
});
