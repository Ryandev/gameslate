import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { osFor } from '../current.js';
import type { UninstallRecord } from '../os.js';
import { windowsDesktop, windowsDesktopReading } from './windows-desktop.js';
import { INNO_APP_ID, readUninstallRecords } from './windows-install.js';

const FOLDER = 'C:\\Users\\user\\AppData\\Local\\Programs\\Mabel';
const EXE = `${FOLDER}\\app\\Mabel.exe`;
/* the start of an Inno record: its ID, then the AppId it uninstalls, padded */
const head = (appId: string, encoding: BufferEncoding = 'latin1') =>
    Buffer.concat([
        Buffer.from('Inno Setup Uninstall Log (b) 64-bit'.padEnd(64, '\0'), 'latin1'),
        Buffer.from(appId.padEnd(128, '\0'), encoding),
    ]);
const OURS = { exe: `${FOLDER}\\unins000.exe`, head: head(INNO_APP_ID) };
const desktopWith = (...rs: UninstallRecord[]) => windowsDesktopReading(() => rs);

describe('Windows behind Os.desktop', () => {
    it('OSDESK-01: opens a page with explorer.exe by its full path under SystemRoot, never a bare name; no SystemRoot is an error', () => {
        expect(windowsDesktop.pageOpener({ SystemRoot: 'C:\\WINDOWS' })).toBe(
            'C:\\WINDOWS\\explorer.exe',
        );
        expect(() => windowsDesktop.pageOpener({})).toThrow('SystemRoot is not set');
        expect(() => windowsDesktop.pageOpener({ SystemRoot: '' })).toThrow(
            'SystemRoot is not set',
        );
    });

    it('OSDESK-02: does not scan /proc for games', () => {
        expect(windowsDesktop.directAttach).toBe(false);
        expect(windowsDesktop.waitsForFileInUse).toBe(true);
    });

    it('OSDESK-03: has the tray', () => {
        expect(windowsDesktop.tray).toBe(true);
    });

    it('OSDESK-04: runs the uninstaller from the page, paths shown with a backslash', () => {
        expect(windowsDesktop.uninstallsFromPage).toBe(true);
        expect(windowsDesktop.pathSeparator).toBe('\\');
    });

    it('OSDESK-04, UNINSTALL-09: the install folder is the one above app\\Mabel.exe, and nothing else is a bundle', () => {
        const folder = 'C:\\Users\\u\\AppData\\Local\\Programs\\Mabel';
        expect(windowsDesktop.installFolderOf(`${folder}\\app\\mabel.EXE`)).toBe(folder);
        expect(windowsDesktop.installFolderOf(`${folder}\\APP\\Mabel.exe`)).toBe(folder);
        expect(windowsDesktop.installFolderOf(`${folder}\\apps\\Mabel.exe`)).toBeNull();
        expect(windowsDesktop.installFolderOf(`${folder}\\Mabel.exe`)).toBeNull();
        expect(windowsDesktop.installFolderOf(`${folder}\\app\\node.exe`)).toBeNull();
    });

    it('OSDESK-05: reports itself as Node names it: win32', () => {
        expect(windowsDesktop.platformName).toBe('win32');
    });

    it('OSDESK-07, UNINSTALL-03: the installer’s Mabel is the one whose folder holds Inno’s record naming Mabel, with the uninstaller beside it', () => {
        expect(desktopWith(OURS).findInstall(EXE)).toEqual({
            install: { kind: 'installer', folder: FOLDER },
            uninstaller: `${FOLDER}\\unins000.exe`,
        });
        /* Advanced install into another app's folder: its unins000 is that app's, Mabel's
         * is unins001, in either encoding */
        const other = { exe: `${FOLDER}\\unins000.exe`, head: head('{SOME-OTHER-APP}') };
        for (const encoding of ['latin1', 'utf16le'] as const)
            expect(
                desktopWith(other, {
                    exe: `${FOLDER}\\unins001.exe`,
                    head: head(INNO_APP_ID, encoding),
                }).findInstall(EXE).uninstaller,
            ).toBe(`${FOLDER}\\unins001.exe`);
    });

    it('OSDESK-07, UNINSTALL-09: no record naming Mabel is an unpacked folder; two are an error, said as one', () => {
        const unpacked = { install: { kind: 'unpacked', folder: FOLDER }, uninstaller: null };
        expect(desktopWith().findInstall(EXE)).toEqual(unpacked);
        expect(
            desktopWith({ exe: OURS.exe, head: head('{SOME-OTHER-APP}') }).findInstall(EXE),
        ).toEqual(unpacked);
        expect(() =>
            desktopWith(OURS, { ...OURS, exe: `${FOLDER}\\unins001.exe` }).findInstall(EXE),
        ).toThrow(/2 uninstall records for Mabel/);
    });

    it('OSDESK-07, UNINSTALL-09: not a bundle in app\\ is not offered, and no folder is read', () => {
        const unsupported = { install: { kind: 'unsupported' }, uninstaller: null };
        const never = windowsDesktopReading(() => {
            throw new Error('read a folder');
        });
        expect(never.findInstall('C:\\Program Files\\nodejs\\node.exe')).toEqual(unsupported);
        expect(never.findInstall(`${FOLDER}\\Mabel.exe`)).toEqual(unsupported);
    });

    it('OSDESK-07, UNINSTALL-03: reads each record’s start, only beside a plain unins<NNN>.exe, never through a link', () => {
        const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-uninstall-records-'));
        try {
            const big = Buffer.concat([head(INNO_APP_ID), Buffer.alloc(4096, 1)]);
            fs.writeFileSync(path.join(work, 'unins000.dat'), big);
            fs.writeFileSync(path.join(work, 'unins000.exe'), 'exe');
            /* a record with no uninstaller, one beside a link, and names that aren't records */
            fs.writeFileSync(path.join(work, 'unins001.dat'), head(INNO_APP_ID));
            fs.writeFileSync(path.join(work, 'unins002.dat'), head(INNO_APP_ID));
            fs.symlinkSync(path.join(work, 'unins000.exe'), path.join(work, 'unins002.exe'));
            fs.symlinkSync(path.join(work, 'unins000.dat'), path.join(work, 'unins003.dat'));
            fs.writeFileSync(path.join(work, 'unins003.exe'), 'exe');
            fs.writeFileSync(path.join(work, 'unins0000.dat'), head(INNO_APP_ID));
            fs.writeFileSync(path.join(work, 'uninstall.dat'), head(INNO_APP_ID));
            const found = readUninstallRecords(work);
            expect(found.map(r => r.exe)).toEqual([path.join(work, 'unins000.exe')]);
            expect(found[0]?.head.length).toBe(512);
            expect(found[0]?.head.equals(big.subarray(0, 512))).toBe(true);
            /* a folder that can't be read is no answer, never "unpacked" */
            expect(() => readUninstallRecords(path.join(work, 'missing'))).toThrow(/ENOENT/);
        } finally {
            fs.rmSync(work, { recursive: true, force: true });
        }
    });

    describe('OSDESK-08: whether the session has a screen to open a page on', () => {
        it('an ordinary session has one; an SSH session (OpenSSH on Windows) does not', () => {
            expect(windowsDesktop.hasScreen({})).toBe(true);
            expect(windowsDesktop.hasScreen({ SSH_CONNECTION: '1.2.3.4 5 6.7.8.9 22' })).toBe(
                false,
            );
            expect(windowsDesktop.hasScreen({ SSH_TTY: 'x' })).toBe(false);
        });
    });

    describe('OSDESK-09: whether Mabel runs with more rights than the player', () => {
        const env = { SystemRoot: 'C:\\WINDOWS' };
        it('asks fltmc.exe by its full path under SystemRoot, which only an elevated token may run', () => {
            const ran: string[] = [];
            const probe = (program: string) => {
                ran.push(program);
                return true;
            };
            expect(windowsDesktopReading(() => [], probe).elevated(env)).toBe(true);
            expect(ran).toEqual(['C:\\WINDOWS\\System32\\fltmc.exe']);
            expect(
                windowsDesktopReading(
                    () => [],
                    () => false,
                ).elevated(env),
            ).toBe(false);
        });

        it('no SystemRoot is an error: it is not taken for "not elevated"', () => {
            expect(() =>
                windowsDesktopReading(
                    () => [],
                    () => false,
                ).elevated({}),
            ).toThrow('SystemRoot is not set');
        });
    });

    it('UPDATES-37: the Apps list is written through Os: the installer’s folder only, by reg.exe under SystemRoot, and Linux has none', async () => {
        const calls: { program: string; args: string[] }[] = [];
        const values: Record<string, string> = {
            'Inno Setup: App Path': FOLDER,
            DisplayVersion: '2.5.0',
        };
        const run = (program: string, args: string[]) => {
            calls.push({ program, args });
            const [verb, , , name = ''] = args;
            if (verb === 'add') return Promise.resolve({ code: 0, out: '' });
            return Promise.resolve({
                code: 0,
                out: `    ${name}    REG_SZ    ${values[name] ?? ''}\r\n`,
            });
        };
        const ask = { installFolder: FOLDER, version: '2.6.0', env: { SystemRoot: 'C:\\WINDOWS' } };
        const installer = windowsDesktopReading(
            () => [OURS],
            () => false,
            run,
        );
        expect(await installer.recordInstalledVersion(ask)).toBe('written');
        expect(calls.map(call => call.program)).toEqual(
            calls.map(() => 'C:\\WINDOWS\\System32\\reg.exe'),
        );
        const zip = windowsDesktopReading(
            () => [],
            () => false,
            run,
        );
        calls.length = 0;
        expect(await zip.recordInstalledVersion(ask)).toBe('not-installed');
        expect(calls).toEqual([]);
        expect(await osFor('linux').desktop.recordInstalledVersion(ask)).toBe('unsupported');
    });
});
