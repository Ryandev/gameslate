import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { neverReadableIn } from '@gameslate/sdk';
import { daemonPaths } from './daemon-paths.js';

/* The systemd unit's sandbox (security audit L9) against what the daemon really writes. */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const unit = read('deploy/gameslate.service');

const HOME = '/home/user';
const RUNTIME = '/run/user/1000';
/** every value of a directive, its words split, specifiers filled in */
const valuesOf = (key: string) =>
    unit
        .split('\n')
        .filter(l => l.startsWith(`${key}=`))
        .flatMap(l => l.slice(key.length + 1).split(/\s+/))
        .filter(w => w !== '')
        .map(w => w.replaceAll('%h', HOME).replaceAll('%t', RUNTIME));

const paths = daemonPaths({
    env: { XDG_RUNTIME_DIR: RUNTIME },
    home: HOME,
    uid: 1000,
    platform: 'linux',
    tmpDir: '/tmp',
    here: '/opt/gameslate',
});
const written = [
    paths.configDir,
    path.dirname(paths.imageHashesFile),
    paths.installedRoot,
    paths.localAssetsDir,
    paths.downloadsDir,
];

describe('the daemon unit sandbox', () => {
    it.each([
        'NoNewPrivileges=yes',
        'ProtectSystem=strict',
        'ProtectHome=read-only',
        'PrivateTmp=yes',
        'TemporaryFileSystem=%t:ro',
        'RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK',
        'LockPersonality=yes',
        'RestrictSUIDSGID=yes',
        'SystemCallArchitectures=native',
    ])('sets %s', line => {
        expect(unit.split('\n')).toContain(line);
    });

    it("leaves V8's JIT and the /proc scan working", () => {
        expect(unit).not.toMatch(/^MemoryDenyWriteExecute=/m);
        expect(unit).not.toMatch(/^ProtectProc=invisible/m);
    });

    it('lets the daemon write every folder it writes', () => {
        expect(valuesOf('ReadWritePaths').sort()).toEqual([...written].sort());
    });

    it('keeps the launch wrappers socket in the one runtime folder it shows', () => {
        expect(path.dirname(paths.ipcSocketPath)).toBe(`${RUNTIME}/gameslate`);
        expect(valuesOf('RuntimeDirectory')).toEqual(['gameslate']);
        expect(valuesOf('BindPaths')).toEqual([`${RUNTIME}/gameslate`]);
    });

    it('hides every place plugins may never read, but its own folders', () => {
        const own = [paths.configDir, path.join(HOME, '.local/share/gameslate')];
        const never = neverReadableIn(HOME)
            .map(n => n.folder)
            .filter(f => !own.includes(f));
        expect(valuesOf('InaccessiblePaths').sort()).toEqual(never.map(f => `-${f}`).sort());
    });

    it.each(['tools/deploy-chimeraos.mjs', 'deploy/install-chimeraos.sh'])(
        '%s makes the folders systemd does not before the unit starts',
        script => {
            const text = read(script);
            for (const dir of [paths.installedRoot, paths.localAssetsDir, paths.downloadsDir]) {
                expect(text).toContain(dir.replace(HOME, '~'));
            }
        },
    );
});

describe('the daemon socket folder without systemd (#41)', () => {
    const socketFor = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv = {}) =>
        daemonPaths({
            env,
            home: HOME,
            uid: 501,
            platform,
            tmpDir: '/var/folders/ab/cd/T',
            here: '/opt/gameslate',
        }).ipcSocketPath;

    it("keeps systemd's /run/user/<uid> on Linux", () => {
        expect(socketFor('linux')).toBe('/run/user/501/gameslate/gameslate.sock');
    });

    it('uses a folder the uid names in the temporary folder on macOS, which has no /run/user', () => {
        expect(socketFor('darwin')).toBe(
            '/var/folders/ab/cd/T/gameslate-501/gameslate/gameslate.sock',
        );
    });

    it.each(['linux', 'darwin'] as const)('still takes XDG_RUNTIME_DIR on %s', platform => {
        expect(socketFor(platform, { XDG_RUNTIME_DIR: '/x' })).toBe('/x/gameslate/gameslate.sock');
    });
});
