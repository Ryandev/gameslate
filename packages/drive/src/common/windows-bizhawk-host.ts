import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { monotonicMs } from '@gameslate/sources';
import { windowsPath } from './bizhawk.js';
import { installPinnedZip } from './bizhawk-install.js';
import type { BizhawkHost } from './bizhawk-run.js';
import { nodeRunFiles } from './run-files.js';
import {
    killWindowsProcess,
    localAppData,
    startWindowsProgram,
    windowsProcessAlive,
    windowsProcessesNamed,
    wslDistro,
} from './windows-host.js';

/* BizHawk on the Windows host, from WSL (common/bizhawk-run.ts runs it; pc-host.ts is the gaming PC's) */

export const windowsBizhawkHost: BizhawkHost = {
    gameslateDir: () => path.join(localAppData(), 'GameSlate'),
    windowsPath: p => windowsPath(p, wslDistro()),
    release: tag => {
        const json: unknown = JSON.parse(
            execFileSync('gh', ['api', `repos/TASEmulators/BizHawk/releases/tags/${tag}`], {
                encoding: 'utf8',
            }),
        );
        return json;
    },
    install: (url, dir, sha256) =>
        installPinnedZip(url, dir, sha256, {
            download: (from, zip) => execFileSync('curl', ['-sSfL', '-o', zip, from]),
            unpack: (zip, to) => execFileSync('unzip', ['-q', '-o', zip, '-d', to]),
        }),
    start: startWindowsProgram,
    alive: windowsProcessAlive,
    kill: killWindowsProcess,
    running: () => windowsProcessesNamed('EmuHawk'),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    now: monotonicMs,
    files: nodeRunFiles,
};
