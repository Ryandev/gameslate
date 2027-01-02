import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { guardNotNull, neverReadableIn } from '@mabelguide/sdk';
import { osFor } from '@mabelguide/sources';
import { DATA_FOLDERS } from '../cli/uninstall.js';
import { daemonPaths, type DaemonPaths } from './daemon-paths.js';

/* The systemd unit's sandbox (security audit L9) against what the daemon really writes. */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const unit = read('deploy/mabel.service');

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
    dirs: osFor('linux').dirs,
    here: '/opt/mabel',
});
const socketOf = (endpoint: DaemonPaths['ipcEndpoint']): string => {
    if (endpoint.kind !== 'unix-socket') throw new Error(endpoint.why);
    return endpoint.path;
};
const written = [
    paths.configDir,
    path.dirname(paths.imageHashesFile),
    paths.installedRoot,
    paths.localAssetsDir,
    paths.downloadsDir,
];

describe('an install that updates itself', () => {
    it('LINUXINSTALL-74: is known by its version and its unit, and Mabel asks in its runtime folder', () => {
        const data = path.join(HOME, '.local/share/mabel');
        expect(paths.ownUpdater).toEqual({
            versionFile: path.join(data, '.mabel-version'),
            unitFile: path.join(HOME, '.config/systemd/user/mabel-update.path'),
            updateDir: path.join(data, 'update'),
            requestDir: path.dirname(socketOf(paths.ipcEndpoint)),
        });
    });
});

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

    it('OSDIR-04: lets the daemon write every folder it writes', () => {
        expect(valuesOf('ReadWritePaths').sort()).toEqual([...written].sort());
    });

    it('keeps the launch wrappers socket in the one runtime folder it shows', () => {
        expect(path.dirname(socketOf(paths.ipcEndpoint))).toBe(`${RUNTIME}/mabel`);
        expect(valuesOf('RuntimeDirectory')).toEqual(['mabel']);
        expect(valuesOf('BindPaths')).toEqual([`${RUNTIME}/mabel`]);
    });

    it("PLUGINS-70: the plugin folders are the data folder's, the player's installs and the developer's, never the bundle's", () => {
        expect(paths.pluginDirs).toEqual([
            path.join(HOME, '.local/share/mabel/plugins'),
            path.join(HOME, '.local/share/mabel/installed/plugins'),
        ]);
        const dev = daemonPaths({
            env: { MABEL_PLUGINS_DIR: '/work/dist/plugins' },
            home: HOME,
            uid: 1000,
            dirs: osFor('linux').dirs,
            here: '/opt/mabel',
        });
        expect(dev.pluginDirs).toContain('/work/dist/plugins');
        expect(dev.pluginDirs).not.toContain('/opt/mabel/plugins');
    });

    it('hides every place plugins may never read, but its own folders', () => {
        const own = [paths.configDir, path.join(HOME, '.local/share/mabel')];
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

describe('the daemon asks the OS for its folders and endpoint (OSDIR-01, OSDIR-03, OSDIR-05)', () => {
    const forOs = (id: 'linux' | 'win32', env: NodeJS.ProcessEnv = {}, uid?: number) =>
        daemonPaths({ env, home: HOME, uid, dirs: osFor(id).dirs, here: '/opt/mabel' });

    it("keeps systemd's /run/user/<uid> on Linux", () => {
        expect(forOs('linux', {}, 501).ipcEndpoint).toEqual({
            kind: 'unix-socket',
            path: '/run/user/501/mabel/mabel.sock',
        });
    });

    it('takes XDG_RUNTIME_DIR and MABEL_SOCK', () => {
        expect(forOs('linux', { XDG_RUNTIME_DIR: '/x' }, 1).ipcEndpoint).toEqual({
            kind: 'unix-socket',
            path: '/x/mabel/mabel.sock',
        });
        expect(forOs('linux', { MABEL_SOCK: '/s' }, 1).ipcEndpoint).toEqual({
            kind: 'unix-socket',
            path: '/s',
        });
    });

    it('never makes a uid up on Linux', () => {
        expect(() => forOs('linux')).toThrow(/no user id/);
    });

    it('OSDIR-06: says a socket path past the limit, naming it, the limit and MABEL_SOCK', () => {
        const long = '/' + 'a'.repeat(120);
        const said = forOs('linux', { MABEL_SOCK: long }, 1).ipcPathProblem;
        expect(said).toMatch(/is 121 bytes, past the 107/);
        expect(said).toContain(long);
        expect(said).toContain('MABEL_SOCK');
        expect(forOs('linux', { MABEL_SOCK: '/s' }, 1).ipcPathProblem).toBeNull();
        expect(forOs('win32').ipcPathProblem).toBeNull();
    });

    it('has no runtime folder and no endpoint on Windows, with no uid', () => {
        expect(forOs('win32').ipcEndpoint.kind).toBe('none');
    });

    it('OSDIR-02: the folders it keeps are the same on both OSes, DATA_FOLDERS', () => {
        const [config, data, cache] = DATA_FOLDERS;
        guardNotNull(config, 'DATA_FOLDERS has no config folder');
        guardNotNull(data, 'DATA_FOLDERS has no data folder');
        guardNotNull(cache, 'DATA_FOLDERS has no cache folder');
        for (const id of ['linux', 'win32'] as const) {
            const p = forOs(id, {}, 1);
            expect(p.configDir).toBe(path.join(HOME, ...config));
            expect(p.imageHashesFile).toBe(path.join(HOME, ...cache, 'image-hashes.json'));
            expect(p.installedRoot).toBe(path.join(HOME, ...data, 'installed'));
        }
    });
});

describe('PLUGINS-80: where the installer choice file is', () => {
    const forWindows = (env: NodeJS.ProcessEnv) =>
        daemonPaths({
            env,
            home: HOME,
            uid: undefined,
            dirs: osFor('win32').dirs,
            here: '/opt/mabel',
        });

    it("PLUGINS-80: beside the install's top folder when the launcher names it, else in the data folder", () => {
        expect(forWindows({ MABEL_APP_DIR: '/home/user/Mabel' }).wantedFile).toBe(
            path.join('/home/user/Mabel', 'plugins-wanted.json'),
        );
        expect(forWindows({}).wantedFile).toBe(
            path.join(HOME, '.local', 'share', 'mabel', 'plugins-wanted.json'),
        );
    });

    it('LINUXINSTALL-73: the file that says updates start off is beside it', () => {
        for (const env of [{}, { MABEL_APP_DIR: '/home/user/Mabel' }]) {
            const paths = forWindows(env);
            expect(paths.updatesStartOffFile).toBe(
                path.join(path.dirname(paths.wantedFile), 'updates-start-off'),
            );
        }
    });
});
