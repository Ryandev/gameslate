import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OsUnsupportedError, osFor } from '@gameslate/sources';
import { demoOs } from '../tools/demo-os.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

/* what an entry file pulls in by relative imports; packages stay out, so only this repo's own files count */
async function filesOf(entry: string): Promise<{ inputs: string[]; text: string }> {
    const built = await esbuild.build({
        absWorkingDir: root,
        entryPoints: [entry],
        bundle: true,
        packages: 'external',
        platform: 'node',
        format: 'esm',
        write: false,
        metafile: true,
        outfile: 'out.mjs',
        define: { __GAMESLATE_VERSION__: '"0"', __GAMESLATE_UPDATE_ROOT_KEY__: 'null' },
    });
    return {
        inputs: Object.keys(built.metafile.inputs),
        text: built.outputFiles.map(f => f.text).join('\n'),
    };
}

describe('the demo OS', () => {
    it('OSPROC-15: has an empty process table and nothing running', () => {
        const { processes } = demoOs;
        expect(demoOs.id).toBe('demo');
        expect(processes.list()).toEqual([]);
        expect(processes.listPids()).toEqual([]);
        expect(processes.emulators()).toEqual([]);
        expect(processes.isRunning(process.pid)).toBe(false);
        expect(processes.parentPid(process.pid)).toBeNull();
        expect(processes.stat(process.pid)).toBeNull();
    });

    it("OSPROC-15: refuses to read any process's memory, files or sockets, naming demo", () => {
        const { processes } = demoOs;
        const reads = [
            () => processes.openMemory(process.pid),
            () => processes.memoryFile(process.pid),
            () => processes.commandLine(process.pid),
            () => processes.exePath(process.pid),
            () => processes.workingDirectory(process.pid),
            () => processes.environment(process.pid),
            () => processes.executableBuildId(process.pid),
            () => processes.mappedPeExecutables(process.pid),
            () => processes.ownerUid(process.pid),
            () => processes.udpSocketTables(),
        ];
        for (const read of reads) {
            expect(read).toThrow(OsUnsupportedError);
            expect(read).toThrow(/demo can't/);
        }
    });

    it('OSDESK-07: answers unsupported from findInstall, as every OS that cannot uninstall from the page does', () => {
        const desktops = [osFor('linux'), osFor('win32'), demoOs]
            .map(os => os.desktop)
            .filter(desktop => !desktop.uninstallsFromPage);
        /* the demo and Linux both; a list that lost one would pass on nothing */
        expect(desktops).toContain(demoOs.desktop);
        expect(desktops).toContain(osFor('linux').desktop);
        for (const desktop of desktops) {
            expect(desktop.findInstall('/usr/bin/node')).toEqual({
                install: { kind: 'unsupported' },
                uninstaller: null,
            });
        }
    });

    it('OSPROC-15: is no platform: no osFor platform maps to it, and no os/ folder holds it', () => {
        expect(osFor('linux')).not.toBe(demoOs);
        expect(osFor('win32')).not.toBe(demoOs);
        expect(() => osFor('darwin')).toThrow(/Linux and Windows only/);
        expect(fs.existsSync(path.join(root, 'packages/sources/src/os/demo'))).toBe(false);
    });
});

describe('macOS stays unsupported for real use', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.resetModules();
    });

    it('OSPROC-16: osFor darwin still throws, and so does a real start on darwin', async () => {
        vi.resetModules();
        const platform = Object.getOwnPropertyDescriptor(process, 'platform');
        Object.defineProperty(process, 'platform', { value: 'darwin' });
        try {
            const fresh = await import('@gameslate/sources');
            expect(() => fresh.osFor('darwin')).toThrow(/Linux and Windows only, not darwin/);
            expect(() => fresh.startOs({ koffiPath: 'koffi.node' })).toThrow(
                /Linux and Windows only, not darwin/,
            );
            expect(() => fresh.currentOs()).toThrow(/Linux and Windows only, not darwin/);
        } finally {
            if (platform) Object.defineProperty(process, 'platform', platform);
        }
    });

    it("OSPROC-16: the shipped bundle's entry gives no OS and holds no demo OS", async () => {
        expect(read('packages/daemon/src/cli/main.ts')).toMatch(/runCli\(\);/);
        const real = await filesOf('packages/daemon/src/cli/main.ts');
        expect(real.inputs.filter(f => /demo-os|demo-daemon-main/.test(f))).toEqual([]);
        expect(real.text).not.toContain('the demo OS reads no process');
    });

    it("OSPROC-16: the demo's entry is the one that gives the demo OS", async () => {
        const demo = await filesOf('tools/demo-daemon-main.ts');
        expect(demo.inputs.some(f => f.endsWith('tools/demo-os.ts'))).toBe(true);
        expect(read('tools/demo-daemon-main.ts')).toMatch(/runCli\(demoOs\)/);
    });

    /* skipped, and shown as skipped, where `yarn build` hasn't run; CI builds before it tests */
    it.skipIf(!fs.existsSync(path.join(root, 'dist/gameslate.mjs')))(
        'OSPROC-16: the built shipped bundle holds no string only the demo OS holds',
        () => {
            const built = read('dist/gameslate.mjs');
            expect(built).not.toContain('the demo OS reads no process');
            expect(built).not.toContain('the demo OS needs GAMESLATE_SOCK');
            expect(built).not.toContain('demoProcesses');
        },
    );

    it('OSPROC-16: no package or deploy lists the demo bundle', () => {
        for (const file of [
            'tools/package-release.mjs',
            'tools/package-windows-tester.mjs',
            'tools/package-windows-installer.mjs',
            'tools/deploy-chimeraos.mjs',
        ]) {
            expect(read(file), file).not.toContain('gameslate-demo');
        }
    });
});

describe('the demo session', () => {
    it('OSPROC-17: starts the demo bundle, built by yarn build, and never the shipped one', () => {
        const session = read('tools/demo-session.mjs');
        expect(session).toContain("'dist/gameslate-demo.mjs'");
        expect(session).not.toMatch(/dist\/gameslate\.mjs/);
        const bundler = read('scripts/bundle-daemon.mjs');
        expect(bundler).toContain("'tools/demo-daemon-main.ts', 'gameslate-demo.mjs'");
        expect(bundler).toContain("'packages/daemon/src/cli/main.ts', 'gameslate.mjs'");
    });
});
