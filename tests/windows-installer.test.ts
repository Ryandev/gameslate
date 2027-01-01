import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
    folderFiles,
    installerName,
    isccArgs,
    readInnoPin,
} from '../tools/package-windows-installer.mjs';
import { daemonPaths } from '../packages/daemon/src/config/daemon-paths.js';
import { KNOWN_PLUGINS } from '../packages/daemon/src/install/known-plugins.js';
import { osFor } from '../packages/sources/src/os/current.js';
import { MENU_IDS } from '../packages/daemon/src/tray/menu.js';
import { DATA_FOLDERS, uninstallArgs } from '../packages/daemon/src/cli/uninstall.js';
import { APPS_LIST_KEY } from '../packages/sources/src/os/windows/windows-apps-list.js';
import { INNO_APP_ID as APP_ID } from '../packages/sources/src/os/windows/windows-install.js';
import { TRAY_CLASS } from '../packages/daemon/src/tray/worker.js';
import { pinnedDownload, sha256Of, zipEntries } from '../tools/package-windows-tester.mjs';

/*
 * The Windows installer (docs/specs/windows-installer.md, INSTALLER-01..12). The script, the
 * build tool and the workflows are checked everywhere; the built installer is installed, run and
 * uninstalled on Windows only when asked (MABEL_WINDOWS_LIVE=1 and MABEL_INSTALLER, its
 * path: CI's Windows job), in folders of its own, with a home folder and port of its own.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const ISS = fs.readFileSync(path.join(ROOT, 'deploy/windows/Mabel.iss'), 'utf8');
const LAUNCHER = fs.readFileSync(path.join(ROOT, 'deploy/windows/Mabel.cmd'), 'utf8');
const CI = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
const RELEASE = fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8');
const README = fs
    .readFileSync(path.join(ROOT, 'deploy/windows/README-tester.md'), 'utf8')
    .replace(/\s+/g, ' ');

/* one [Section] of the script, its lines without comments */
function section(name: string): string[] {
    const start = ISS.indexOf(`\n[${name}]`);
    if (start < 0) throw new Error(`no [${name}]`);
    const end = ISS.indexOf('\n[', start + 1);
    return ISS.slice(start, end < 0 ? undefined : end)
        .split(/\r?\n/)
        .slice(2)
        .filter(l => l.trim() !== '' && !l.startsWith(';'));
}

/* one Pascal routine, from its header to its closing `end;` at the start of a line */
function routine(header: string): string {
    const start = ISS.indexOf(header);
    if (start < 0) throw new Error(`no ${header}`);
    return ISS.slice(start, ISS.indexOf('\nend;', start));
}

const setup = section('Setup');
const LEFT_BEHIND = 'Mabel-certificate-key-left-behind.txt';

describe('the installer script', () => {
    it('INSTALLER-02: per user, no administrator prompt, into the programs folder, with the welcome page', () => {
        for (const line of [
            'PrivilegesRequired=lowest',
            'DefaultDirName={localappdata}\\Programs\\Mabel',
            'DisableWelcomePage=no',
            'DisableReadyPage=yes',
            'DisableProgramGroupPage=yes',
        ])
            expect(setup).toContain(line);
        /* no dialog offering to install for all users, which would ask for administrator rights */
        expect(ISS).not.toMatch(/PrivilegesRequiredOverridesAllowed/);
        expect(section('Icons')[0]).toMatch(/^Name: "\{autoprograms\}\\Mabel"/);
    });

    it('INSTALLER-02, INSTALLER-03: the welcome page has Install and Advanced install, and only Advanced shows the folder and the tickbox', () => {
        expect(routine('procedure CurPageChanged')).toMatch(
            /if CurPageID = wpWelcome then[\s\S]*NextButton\.Caption := 'Install'/,
        );
        expect(routine('procedure InitializeWizard')).toMatch(
            /AdvancedButton\.Caption := 'Advanced install\.\.\.'/,
        );
        /* Inno's own "Click Next to continue" under the welcome text: there is no Next there */
        expect(section('Messages')).toContain(
            'ClickNext=Click Install, or Advanced install... to choose the folder, or Cancel to exit Setup.',
        );
        expect(routine('function ShouldSkipPage')).toMatch(
            /Result := \(not AdvancedInstall\) and \(\(PageID = wpSelectDir\) or \(PageID = wpSelectTasks\) or \(PageID = PluginsPage\.ID\)\)/,
        );
        /* the icon's tickbox starts unticked, and only it makes the desktop icon (and INSTALLER-15's) */
        expect(section('Tasks')[0]).toBe(
            'Name: "desktopicon"; Description: "Create a desktop icon"; Flags: unchecked',
        );
        expect(section('Tasks')).toHaveLength(2);
        expect(section('Icons')[1]).toMatch(
            /^Name: "\{autodesktop\}\\Mabel".*; Tasks: desktopicon$/,
        );
    });

    it('INSTALLER-04, INSTALLER-05: both icons and Finish run Mabel.cmd --open; Finish is ticked, as the player, and a silent install runs nothing', () => {
        for (const line of [...section('Icons'), ...section('Run')])
            expect(line).toMatch(
                /Filename: "\{app\}\\Mabel\.cmd"; Parameters: "--open"; WorkingDir: "\{app\}"/,
            );
        const [run] = section('Run');
        expect(run).toMatch(/Description: "Run Mabel now"/);
        expect(run).toMatch(/Flags: postinstall nowait skipifsilent shellexec runasoriginaluser$/);
        expect(run).not.toMatch(/unchecked/);
    });

    it('INSTALLER-04: --open opens the page on that start, and a Restart (exit 75) goes back to the first-run rule', () => {
        const lines = LAUNCHER.split(/\r?\n/);
        expect(lines).toContain('if "%~1"=="--open" set "HIDDEN=--hidden-open"');
        expect(lines).toContain('if "%~1"=="--hidden-open" goto hiddenopen');
        const set = lines.indexOf('if "%OPEN_NOW%"=="yes" set "MABEL_OPEN_PAGE=1"');
        expect(lines[set - 1]).toBe('set "OPEN_LATER=%MABEL_OPEN_PAGE%"');
        const node = lines.indexOf('"%HERE%app\\Mabel.exe"');
        expect(node).toBeGreaterThan(set);
        expect(lines.slice(node + 1, node + 3)).toEqual([
            'set "CODE=%ERRORLEVEL%"',
            'set "MABEL_OPEN_PAGE=%OPEN_LATER%"',
        ]);
        /* the start loop is below both: a restart runs Mabel.exe again without passing --open's line */
        expect(lines.indexOf(':start')).toBeGreaterThan(set);
    });

    it('INSTALLER-06: an Apps list entry, with name, version, publisher and icon', () => {
        for (const line of [
            'AppName=Mabel',
            'AppVersion={#AppVersion}',
            'AppPublisher=Mabel',
            'UninstallDisplayIcon={app}\\mabel.ico',
        ])
            expect(setup).toContain(line);
        /* an upgrade finds the install by it */
        expect(setup).toContain('AppId={{D2D3C5E2-4180-4A75-84D4-E2C3676AC77C}');
    });

    it("INSTALLER-07, INSTALLER-09: stops only the folder's own Mabel.exe, by its exact path, through the tray's Quit first", () => {
        const find = routine('function FolderProcesses');
        expect(find).toMatch(/Exe := AnsiLowercase\(AddBackslash\(Dir\) \+ 'app\\Mabel\.exe'\)/);
        /* and, for one move, a build from before Mabel.exe, by its own exact path */
        expect(find).toMatch(
            /OldNode := AnsiLowercase\(AddBackslash\(Dir\) \+ 'app\\node\\node\.exe'\)/,
        );
        expect(find).toMatch(/WHERE Name = ''Mabel\.exe'' OR Name = ''node\.exe''/);
        expect(find).toMatch(/Image := AnsiLowercase\(Item\.ExecutablePath\);/);
        expect(find).toMatch(/if \(Image = Exe\) or \(Image = OldNode\) then/);
        expect(find).not.toMatch(/CommandLine|Pos\(/);
        /* the tray's own window class and Quit id */
        expect(ISS).toContain(`TRAY_CLASS = '${TRAY_CLASS}';`);
        expect(ISS).toContain(`TRAY_QUIT = ${MENU_IDS.quit};`);
        expect(routine('procedure QuitTrays')).toMatch(
            /if HasPid\(Pids, Owner\) then[\s\S]*PostMessage\(Wnd, WM_COMMAND, TRAY_QUIT, 0\)/,
        );
        const stop = routine('function StopFound');
        expect(stop.indexOf('QuitTrays')).toBeLessThan(stop.indexOf('EndProcesses'));
        expect(stop).toMatch(/WaitForFolder\(Dir, STOP_WAIT_MS\)/);
        expect(ISS).toContain('STOP_WAIT_MS = 20000;');
        /* an upgrade stops it too, and a Mabel that won't stop stops the uninstall */
        expect(routine('function PrepareToInstall')).toMatch(/StopMabel\(WizardDirValue\)/);
        expect(routine('procedure CurUninstallStepChanged')).toMatch(
            /if CurUninstallStep = usUninstall then[\s\S]*StopMabel[\s\S]*RaiseException\(Problem\)/,
        );
        expect(ISS).toMatch(/CloseApplications=no/);
    });

    it('INSTALLER-16: a press that Setup is still answering is answered before Windows is asked, and a refused question is never passed over', () => {
        const find = routine('function FolderProcesses');
        expect(find.indexOf('ReplyMessage(0);')).toBeGreaterThan(0);
        expect(find.indexOf('ReplyMessage(0);')).toBeLessThan(find.indexOf('CreateOleObject('));
        /* nothing else asks Windows through COM: each such place would need the same */
        expect(ISS.match(/CreateOleObject\(/g)).toHaveLength(1);
        expect(routine('function StopMabel')).toMatch(
            /try\s+Result := StopFound\(Dir\);\s+except\s+Result := UnaskedProblem\(Dir\);/,
        );
        /* either program FolderProcesses looks for is enough: one alone is in use at a time */
        const unasked = routine('function UnaskedProblem');
        expect(unasked).toMatch(
            /^ {2}if CannotChange\(AddBackslash\(Dir\) \+ 'app\\Mabel\.exe'\) or CannotChange\(AddBackslash\(Dir\) \+ 'app\\node\\node\.exe'\) then$/m,
        );
        expect(unasked).toMatch(/Quit Mabel from its tray icon .*, then try again\./);
        expect(unasked).toMatch(/your account may not change the files in ' \+ Dir/);
        /* the cause is written down, and only there */
        expect(unasked).toMatch(/^ {2}Log\('[^']+' \+ GetExceptionMessage\);$/m);
        /* the launcher's cmd.exe gets the same second as where Windows answered */
        expect(unasked).toMatch(/else\s+\{[^}]*\}\s+Sleep\(1000\);/);
        /* Inno's own words below the sentence say to leave; Back does try again */
        expect(section('Messages')).toContain(
            'CannotContinue=Click Back to try again, or Cancel to exit Setup.',
        );
        expect(setup).toContain('SetupLogging=yes');
        expect(setup).toContain('UninstallLogging=yes');
        expect(routine('function CannotChange')).toMatch(
            /fmOpenReadWrite or fmShareDenyNone[\s\S]*except\s+Result := True;/,
        );
    });

    it("INSTALLER-07, INSTALLER-09: an update's build is removed on uninstall and replaced on upgrade, and the Updates switch survives a second Setup", () => {
        /* a second Setup keeps update\\state.json (the Updates switch), and removes only what is a
         * build or the launcher's marks */
        expect(section('InstallDelete')).toEqual([
            'Type: filesandordirs; Name: "{app}\\app"',
            'Type: filesandordirs; Name: "{app}\\update\\next"',
            'Type: filesandordirs; Name: "{app}\\update\\previous"',
            'Type: filesandordirs; Name: "{app}\\update\\trial"',
            'Type: filesandordirs; Name: "{app}\\update\\put-back"',
            'Type: filesandordirs; Name: "{app}\\update\\incoming-*"',
        ]);
        /* an uninstall removes the whole update folder, and the plugin choice the installer wrote (PLUGINS-83) */
        expect(section('UninstallDelete')).toEqual([
            'Type: filesandordirs; Name: "{app}\\app"',
            'Type: filesandordirs; Name: "{app}\\update"',
            'Type: files; Name: "{app}\\plugins-wanted.json"',
            'Type: files; Name: "{app}\\updates-start-off"',
        ]);
    });

    it('INSTALLER-15: an unticked "Keep Mabel up to date" on a first Advanced install leaves updates-start-off; nothing else is ever written about updates', () => {
        expect(section('Tasks')).toContain(
            'Name: "keepupdated"; Description: "Keep Mabel up to date"; GroupDescription: "Updates:"; Check: OfferKeepUpdated',
        );
        /* ticked by default: no `unchecked` flag on it */
        expect(section('Tasks').find(l => l.includes('keepupdated'))).not.toMatch(/unchecked/);
        /* listed only where no Mabel is there yet, and remembered as offered */
        const offer = routine('function OfferKeepUpdated');
        expect(offer).toContain("not DirExists(AddBackslash(WizardDirValue) + 'app')");
        expect(offer).toContain('UpdatesOffered := True');
        /* written only on a first install that offered it and the player unticked, empty, beside plugins-wanted.json */
        const write = routine('procedure WriteUpdatesChoice');
        expect(write).toContain('if not (UpdatesOffered and FirstInstall) then Exit;');
        expect(write).toContain("if WizardIsTaskSelected('keepupdated') then Exit;");
        expect(write).toContain("ExpandConstant('{app}\\updates-start-off')");
        expect(write).toContain("SaveStringToFile(FileName, '', False)");
        expect(routine('procedure CurStepChanged')).toContain('WriteUpdatesChoice();');
        /* never Mabel's own record, and removed with the install */
        expect(ISS.slice(ISS.indexOf('\n[Code]'))).not.toMatch(/state\.json/);
        expect(section('UninstallDelete')).toContain(
            'Type: files; Name: "{app}\\updates-start-off"',
        );
    });

    it('INSTALLER-08: asks whether to keep the data, keeps it when silent, and deletes it only on a No or /REMOVEDATA', () => {
        const steps = routine('procedure CurUninstallStepChanged');
        expect(steps).toMatch(
            /SuppressibleMsgBox\(\s*'Keep your Mabel data\?'[\s\S]*mbConfirmation, MB_YESNO, IDYES\) = IDYES/,
        );
        expect(steps).toMatch(/Another copy of Mabel on this account/);
        expect(steps).toMatch(/if RemoveDataAsked\(\) then\s+KeepData := False/);
        const deletes = steps.slice(steps.indexOf('if not KeepData then'));
        for (const dir of ['.config\\mabel', '.local\\share\\mabel', '.cache\\mabel'])
            expect(deletes).toContain(
                `DelTree(ExpandConstant('{%USERPROFILE}\\${dir}'), True, True, True)`,
            );
        expect(deletes).toContain("DeleteFile(ExpandConstant('{app}\\Mabel.log'))");
    });

    it('INSTALLER-13, INSTALLER-14: the certificates go on every uninstall, before and outside the data choice, and a folder that stays is said', () => {
        const steps = routine('procedure CurUninstallStepChanged');
        const post = steps.slice(
            steps.indexOf('if CurUninstallStep <> usPostUninstall then Exit;'),
        );
        const call = post.indexOf('RemoveCertificates();');
        expect(call).toBeGreaterThan(0);
        expect(call).toBeLessThan(post.indexOf('if not KeepData then'));
        const remove = routine('procedure RemoveCertificates');
        expect(remove).toContain('DelTree(Folder, True, True, True);');
        expect(remove).toContain('{%USERPROFILE}\\.config\\mabel\\tls');
        /* the result of the delete is the folder itself, not DelTree's answer (a missing folder
         * answers False too) */
        expect(remove).toMatch(/if not DirExists\(Folder\) then/);
        expect(remove).toContain(LEFT_BEHIND);
        /* the note and the message are for the folder that stayed: after the success branch's Exit,
         * and not in it (a box moved into the success branch would tell no one) */
        const exit = remove.indexOf('Exit;');
        expect(exit).toBeGreaterThan(0);
        const stays = remove.slice(exit);
        const gone = remove.slice(0, exit);
        for (const call of ['SaveStringsToUTF8File(Note', 'SuppressibleMsgBox(Text, mbError']) {
            expect(stays, call).toContain(call);
            expect(gone, call).not.toContain(call);
        }
    });

    it('UPDATES-37: the updater writes the entry Setup makes: its key is made from the installer’s AppId', () => {
        expect(ISS).toContain(`AppId={${APP_ID}`);
        expect(APPS_LIST_KEY).toBe(
            `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_ID}_is1`,
        );
    });

    it('UNINSTALL-03: the AppId the daemon finds its uninstaller by is the installer’s', () => {
        /* Inno writes `{{` for a literal `{` */
        expect(/^AppId=\{(\{[0-9A-F-]+\})$/m.exec(ISS)?.[1]).toBe(APP_ID);
    });

    it('UNINSTALL-10: the data folders the page names are the ones the uninstaller deletes, and hold every folder Mabel keeps under the home folder', () => {
        const steps = routine('procedure CurUninstallStepChanged');
        const deletes = steps.slice(steps.indexOf('if not KeepData then'));
        const deleted = [
            ...deletes.matchAll(/DelTree\(ExpandConstant\('\{%USERPROFILE\}\\([^']+)'\)/g),
        ].map(m => m[1]);
        expect(deleted).toEqual(DATA_FOLDERS.map(parts => parts.join('\\')));

        const home = '/home/user';
        const paths = daemonPaths({
            env: {},
            home,
            uid: undefined,
            dirs: osFor('win32').dirs,
            here: '/opt/mabel/app',
        });
        const roots = DATA_FOLDERS.map(parts => path.join(home, ...parts));
        const under = (dir: string, root: string) => {
            const rel = path.relative(root, dir);
            return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
        };
        const kept = Object.entries(paths).flatMap(([name, value]) =>
            (Array.isArray(value) ? value : [value])
                .filter((v): v is string => typeof v === 'string')
                .map(dir => ({ name, dir })),
        );
        /* Windows has no runtime folder, so nothing the daemon names is outside home (OSDIR-03) */
        const homeFolders = kept.filter(k => under(k.dir, home));
        expect(homeFolders.map(k => k.name)).toEqual(
            expect.arrayContaining([
                'configDir',
                'localAssetsDir',
                'downloadsDir',
                'installedRoot',
                'imageHashesFile',
            ]),
        );
        for (const k of homeFolders)
            expect(
                roots.some(root => under(k.dir, root)),
                `${k.name}: ${k.dir}`,
            ).toBe(true);
    });

    it('INSTALLER-10: asks nothing about the game, no setup script, no firewall, no environment, and an interactive elevated run refuses', () => {
        expect(section('Files')[0]).toMatch(
            /Excludes: "Setup-Mabel\.ps1,Setup-Mabel\.cmd,plugins-wanted\.json"/,
        );
        expect(ISS).not.toMatch(
            /\[Registry\]|netsh|NetFirewall|SetEnvironmentVariable|HKCU\\Environment|RegWrite/i,
        );
        expect(routine('function InitializeSetup')).toMatch(
            /if IsAdmin and not WizardSilent then[\s\S]*Result := False/,
        );
    });

    it('INSTALLER-12, NETWORK-13: the README gives the installer, SmartScreen, the switch and the firewall prompt it brings, the disc, uninstalling and the zip undo', () => {
        for (const said of [
            /Windows protected your PC/,
            /Click "More info", check the app's name is Mabel-<version>-Setup\.exe, then click "Run anyway"/,
            /Install: no questions and no administrator password/,
            /Advanced install\.\.\.: choose the folder, and tick "Create a desktop icon"/,
            /"Run Mabel now", ticked/,
            /At first Mabel answers only this laptop, so Windows asks nothing when it starts/,
            /turn on "Let other devices on this network connect"/,
            /When you turn it on, Windows may ask whether it may use the network\. It names Mabel\s+\(publisher Mabel, with Mabel's icon\); its path ends in\s+Programs\\Mabel\\app\\Mabel\.exe/,
            /delete the "Mabel" rules that block/,
            /On public Wi-Fi \(a café, a hotel, a train\), anyone on that network could open Mabel: turn the switch off there/,
            /"Do you want to allow public and private networks to access this app\?", with two buttons\. Click "Allow"/,
            /Leave "Private networks" ticked and "Public networks" unticked, and click "Allow"/,
            /Mabel finds your disc by itself: put your Symphony of the Night \.cue and \.bin together in your Games\\PSX folder/,
            /"Keep your Mabel data\?"/,
            /Setup-Mabel\.cmd -Undo/,
        ])
            expect(README).toMatch(said);
        /* WINDOWS-27: the prompt no longer names Node */
        expect(README).not.toMatch(/Node\.js JavaScript Runtime|node\.exe/);
    });
});

it("INSTALLER-12: the folders the README says to put the disc in are ones the PS1 plugin declares for the README's game", () => {
    const manifest = z
        .object({
            games: z.array(
                z.object({
                    title: z.string(),
                    inputs: z.array(z.object({ folders: z.array(z.string()) })),
                }),
            ),
        })
        .parse(
            JSON.parse(
                fs.readFileSync(
                    path.join(ROOT, 'tests/fixtures/plugin-manifests/ps1.json'),
                    'utf8',
                ),
            ),
        );
    const said =
        /put your (.+?) \.cue and \.bin together in your (\S+) folder \(.*?\) or (\S+?)\./.exec(
            README,
        );
    expect(said).not.toBeNull();
    const [, title = '', ...named] = said ?? [];
    const game = manifest.games.find(g => g.title.includes(title));
    expect(game, title).toBeDefined();
    const declared = (game?.inputs ?? []).flatMap(i => i.folders);
    for (const folder of named) expect(declared).toContain(`~/${folder.replaceAll('\\', '/')}`);
});

describe('the build tool', () => {
    it('INSTALLER-01: the Inno Setup pin is its own release, by version and sha256', () => {
        const pin = readInnoPin(
            fs.readFileSync(path.join(ROOT, 'deploy/windows/innosetup.json'), 'utf8'),
        );
        expect(pin.url).toBe(
            `https://github.com/jrsoftware/issrc/releases/download/is-${pin.version.replaceAll('.', '_')}/innosetup-${pin.version}-x64.exe`,
        );
        const good = {
            version: '7.1.1',
            file: 'innosetup-7.1.1-x64.exe',
            url: pin.url,
            sha256: 'a'.repeat(64),
        };
        expect(() => readInnoPin(JSON.stringify({ ...good, url: pin.url }))).not.toThrow();
        expect(() =>
            readInnoPin(
                JSON.stringify({ ...good, url: 'https://example.com/innosetup-7.1.1-x64.exe' }),
            ),
        ).toThrow(/url must be/);
        expect(() => readInnoPin(JSON.stringify({ ...good, sha256: 'A'.repeat(64) }))).toThrow(
            /sha256/,
        );
        expect(() => readInnoPin(JSON.stringify({ ...good, file: 'other.exe' }))).toThrow(
            /file must be/,
        );
        expect(installerName('2.4.0')).toBe('Mabel-2.4.0-Setup.exe');
        expect(setup).toContain('OutputBaseFilename=Mabel-{#AppVersion}-Setup');
    });

    it('INSTALLER-01: a download, or a cached copy, whose sha256 differs from the pin stops the build', async () => {
        const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-inno-pin-'));
        try {
            const pin = {
                file: 'innosetup-7.1.1-x64.exe',
                sha256: sha256Of(Buffer.from('pinned')),
            };
            fs.writeFileSync(path.join(cache, pin.file), 'not the pinned bytes');
            await expect(pinnedDownload(pin, 'http://127.0.0.1:9/never', cache)).rejects.toThrow(
                /sha256/,
            );
            fs.rmSync(path.join(cache, pin.file));
            const served = vi
                .spyOn(globalThis, 'fetch')
                .mockResolvedValue(new Response('other bytes'));
            try {
                await expect(
                    pinnedDownload(pin, 'https://example.invalid/x', cache),
                ).rejects.toThrow(/sha256/);
                expect(fs.existsSync(path.join(cache, pin.file))).toBe(false);
            } finally {
                served.mockRestore();
            }
            fs.writeFileSync(path.join(cache, pin.file), 'pinned');
            expect((await pinnedDownload(pin, 'http://127.0.0.1:9/never', cache)).toString()).toBe(
                'pinned',
            );
        } finally {
            fs.rmSync(cache, { recursive: true, force: true });
        }
    });

    it("INSTALLER-01: the installer's files are the zip's folder, refused when a name would leave it", () => {
        const zip = (names: string[]) =>
            zipEntries(names.map(name => ({ name, data: Buffer.from(name) })));
        const files = folderFiles(
            zip(['Mabel-2.4.0/Mabel.cmd', 'Mabel-2.4.0/app/Mabel.exe']),
            '2.4.0',
        );
        expect([...files.keys()]).toEqual(['Mabel.cmd', 'app/Mabel.exe']);
        expect(() => folderFiles(zip(['Mabel-2.4.0/../evil.cmd']), '2.4.0')).toThrow(
            /not a plain path/,
        );
        expect(() => folderFiles(zip(['Other/x']), '2.4.0')).toThrow(/outside Mabel-2\.4\.0\//);
        expect(
            isccArgs({ version: '2.4.0', sourceDir: 'S', outDir: 'O', script: 'G.iss' }),
        ).toEqual(['/Q', '/DAppVersion=2.4.0', '/DSourceDir=S', '/OO', 'G.iss']);
    });

    it('INSTALLER-11: CI builds, installs, runs and uninstalls it on both images, and uploads it from main; the release attaches it', () => {
        const job = CI.slice(CI.indexOf('\n  windows:\n'), CI.indexOf('\n  windows-launcher:\n'));
        expect(job).toMatch(/node tools\/package-windows-installer\.mjs/);
        expect(job).toMatch(/MABEL_INSTALLER: .*Mabel-\*-Setup\.exe|MABEL_INSTALLER=/);
        expect(job).toMatch(/yarn vitest run tests\/windows-installer\.test\.ts/);
        expect(job).toMatch(
            /- name: Upload the installer\n {8}if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'\n/,
        );
        expect(job).toMatch(/name: Mabel-Setup-\$\{\{ matrix\.os \}\}/);
        const installer = RELEASE.slice(
            RELEASE.indexOf('\n  installer:\n'),
            RELEASE.indexOf('\n  vouch:\n'),
        );
        expect(installer).toMatch(/runs-on: windows-latest/);
        expect(installer).toMatch(/node tools\/package-windows-installer\.mjs/);
        expect(installer).not.toMatch(/yarn install|secrets\.|contents: write/);
        const publish = RELEASE.slice(RELEASE.indexOf('\n  publish:\n'));
        expect(publish).toMatch(/needs: \[page, build, installer, sign\]/);
        expect(publish).toMatch(/"Mabel-\$v-Setup\.exe" "Mabel-\$v-Setup\.exe\.sha256"/);
    });
});

/* ---- on Windows: the built installer, installed, run and uninstalled ---- */

const INSTALLER = process.env.MABEL_INSTALLER;
const LIVE = process.platform === 'win32' && process.env.MABEL_WINDOWS_LIVE === '1' && !!INSTALLER;
/* room for a loaded runner: a cold start loads every plugin into its sandbox */
const START_BUDGET_MS = 90_000;
const UNINSTALL_KEY =
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{D2D3C5E2-4180-4A75-84D4-E2C3676AC77C}_is1';

function run(file: string, args: string[], env: NodeJS.ProcessEnv = process.env): number {
    try {
        execFileSync(file, args, { env, stdio: 'ignore', timeout: 300_000 });
        return 0;
    } catch (e) {
        return typeof e === 'object' && e !== null && 'status' in e && typeof e.status === 'number'
            ? e.status
            : -1;
    }
}

const keyThere = () => run('reg.exe', ['query', UNINSTALL_KEY]) === 0;

/* the Apps list entry's DisplayVersion, as reg.exe prints it; null when it isn't there */
function displayVersion(): string | null {
    try {
        const out = execFileSync('reg.exe', ['query', UNINSTALL_KEY, '/v', 'DisplayVersion']);
        const line = out
            .toString()
            .split(/\r?\n/)
            .find(l => l.includes('REG_SZ'));
        return line === undefined ? null : (line.split('REG_SZ')[1] ?? '').trim();
    } catch {
        return null;
    }
}

/* stops the folder's own Mabel.exe, by its exact path, as the uninstaller does */
function stopIn(dir: string): void {
    execFileSync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Get-Process Mabel -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${path.join(dir, 'app', 'Mabel.exe')}' } | Stop-Process -Force`,
    ]);
}

/* the folder's own Mabel.exe processes, by their exact path (as the uninstaller finds them) */
function nodesOf(dir: string): string {
    return execFileSync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `@(Get-Process Mabel -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${path.join(dir, 'app', 'Mabel.exe')}' }).Count`,
    ])
        .toString()
        .trim();
}

/*
 * Inno Setup runs the uninstaller's second phase from a copy, <TEMP>\is-*-uninstall.tmp\_unins.tmp.
 * It deletes unins000.exe inside its file removal, before usPostUninstall, where Mabel.iss's
 * [Code] deletes the certificates and the data (Inno 7.1.1, Setup.Uninstall.pas), so unins000.exe
 * gone is not the uninstall done. Just before that it creates _unins-done.tmp beside its copy and
 * keeps it open, sharing only reads, until its process ends: Inno's own sign that it has ended.
 */
const uninstallerFolders = (temp: string) =>
    fs.readdirSync(temp).filter(n => /^is-.+-uninstall\.tmp$/i.test(n));

function uninstallerEnded(folder: string): boolean {
    let fd: number;
    try {
        fd = fs.openSync(path.join(folder, '_unins-done.tmp'), 'r+');
    } catch (e) {
        /* still held open by the uninstaller */
        if (e instanceof Error && 'code' in e && e.code === 'EBUSY') return false;
        throw e;
    }
    fs.closeSync(fd);
    return true;
}

/* a port the system says is free (tests/test-ports.test.ts: never a random draw) */
function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            const port = typeof address === 'object' && address ? address.port : 0;
            server.close(() => resolve(port));
        });
    });
}

/* the uninstaller's second phase runs from a copy of itself: waited for, with room */
async function waitFor(done: () => boolean, budgetMs = 60_000): Promise<boolean> {
    const started = performance.now();
    while (performance.now() - started < budgetMs) {
        if (done()) return true;
        await new Promise(r => setTimeout(r, 500));
    }
    return done();
}

async function answers(port: number, budgetMs: number): Promise<boolean> {
    const started = performance.now();
    while (performance.now() - started < budgetMs) {
        const res = await fetch(`http://127.0.0.1:${port}/api/disc`).catch(() => null);
        if (res?.ok) return true;
        await new Promise(r => setTimeout(r, 500));
    }
    return false;
}

describe.runIf(LIVE)('the installer on Windows (MABEL_WINDOWS_LIVE=1, MABEL_INSTALLER)', () => {
    it(
        'INSTALLER-11, INSTALLER-06, INSTALLER-07, INSTALLER-08, INSTALLER-10: installs silently, runs, and uninstalls leaving nothing; the data kept, then removed only with /REMOVEDATA, a linked data folder never followed',
        { timeout: 600_000 },
        async () => {
            const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-installer-'));
            const dir = path.join(work, 'Mabel');
            const home = path.join(work, 'home');
            fs.mkdirSync(home);
            const port = await freePort();
            const env = {
                ...process.env,
                USERPROFILE: home,
                MABEL_PORT: String(port),
                MABEL_OPEN_PAGE: '0',
                MABEL_DISC: '',
                MABEL_NETCMD_DISC: '',
            };
            const install = () =>
                run(
                    INSTALLER ?? '',
                    ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/DIR=${dir}`],
                    env,
                );
            const uninstall = (...extra: string[]) =>
                run(
                    path.join(dir, 'unins000.exe'),
                    ['/VERYSILENT', '/SUPPRESSMSGBOXES', ...extra],
                    env,
                );

            expect(install()).toBe(0);
            for (const f of [
                'Mabel.cmd',
                'mabel.ico',
                'unins000.exe',
                'app\\Mabel.exe',
                'app\\mabel.mjs',
            ])
                expect(fs.existsSync(path.join(dir, f)), f).toBe(true);
            expect(fs.existsSync(path.join(dir, 'Setup-Mabel.ps1'))).toBe(false);
            expect(keyThere()).toBe(true);

            /* started as Finish's "Run Mabel now" starts it: by the 32-bit Setup.exe, so in the
             * 32-bit cmd, where System32 has no conhost.exe (INSTALLER-05; the launcher's start
             * failed there until 2026-12-18). It answers, and the search says where a disc goes. */
            const windows = process.env.SystemRoot;
            if (!windows) throw new Error('no SystemRoot in the environment');
            const cmd32 = path.join(windows, 'SysWOW64', 'cmd.exe');
            spawn(cmd32, ['/d', '/c', path.join(dir, 'Mabel.cmd'), '--open'], {
                env,
                cwd: dir,
                stdio: 'ignore',
                detached: true,
            }).unref();
            expect(await answers(port, START_BUDGET_MS)).toBe(true);
            expect(nodesOf(dir)).toBe('1');
            const disc: unknown = await (await fetch(`http://127.0.0.1:${port}/api/disc`)).json();
            expect(disc).toMatchObject({ disc: { kind: 'none' } });

            /* a Mabel from another folder (a zip's) is left running: only this folder's
             * Mabel.exe is stopped, never another of that name (INSTALLER-07) */
            const otherNode = path.join(work, 'other', 'app', 'Mabel.exe');
            fs.mkdirSync(path.dirname(otherNode), { recursive: true });
            fs.copyFileSync(process.execPath, otherNode);
            const other = spawn(otherNode, ['-e', 'setInterval(() => {}, 1000)'], {
                stdio: 'ignore',
            });
            const otherAlive = () => other.exitCode === null && other.signalCode === null;

            /* uninstalled while it runs: it is stopped, the data kept (silent: Yes) */
            expect(uninstall()).toBe(0);
            expect(await waitFor(() => !keyThere())).toBe(true);
            expect(nodesOf(dir)).toBe('0');
            expect(otherAlive()).toBe(true);
            other.kill();
            expect(fs.existsSync(path.join(dir, 'app'))).toBe(false);
            /* the uninstaller removes itself last, from a copy of itself, after the key */
            expect(await waitFor(() => !fs.existsSync(path.join(dir, 'unins000.exe')))).toBe(true);
            expect(keyThere()).toBe(false);
            expect(fs.existsSync(path.join(home, '.config', 'mabel'))).toBe(true);

            /* again, with /REMOVEDATA: the data goes, and a linked folder is removed as a link */
            const outside = path.join(work, 'outside');
            fs.mkdirSync(outside);
            fs.writeFileSync(path.join(outside, 'keep.txt'), 'not Mabel');
            fs.rmSync(path.join(home, '.cache', 'mabel'), { recursive: true, force: true });
            fs.mkdirSync(path.join(home, '.cache'), { recursive: true });
            fs.symlinkSync(outside, path.join(home, '.cache', 'mabel'), 'junction');
            expect(install()).toBe(0);
            expect(uninstall('/REMOVEDATA')).toBe(0);
            expect(await waitFor(() => !fs.existsSync(dir))).toBe(true);
            expect(fs.existsSync(path.join(home, '.config', 'mabel'))).toBe(false);
            expect(fs.existsSync(path.join(home, '.cache', 'mabel'))).toBe(false);
            expect(fs.readFileSync(path.join(outside, 'keep.txt'), 'utf8')).toBe('not Mabel');
            expect(fs.existsSync(dir)).toBe(false);
            fs.rmSync(work, { recursive: true, force: true });
        },
    );

    it(
        'PLUGINS-83: every /VERYSILENT /SUPPRESSMSGBOXES install writes the choice it is asked for: the index by default, none, a list; a bad list stops it with status 1 and no folder; a plain Install over kept data never brings a removed plugin back',
        { timeout: 900_000 },
        async () => {
            const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-choice-'));
            const home = path.join(work, 'home');
            fs.mkdirSync(home);
            const port = await freePort();
            const env = {
                ...process.env,
                USERPROFILE: home,
                MABEL_PORT: String(port),
                MABEL_OPEN_PAGE: '0',
                MABEL_DISC: '',
                MABEL_NETCMD_DISC: '',
            };
            const index = KNOWN_PLUGINS.map(k => k.id);
            const [first = '', second = ''] = index;
            expect(index.length).toBeGreaterThanOrEqual(2);
            const dirOf = (name: string) => path.join(work, name);
            const install = (dir: string, ...extra: string[]) =>
                run(
                    INSTALLER ?? '',
                    ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/DIR=${dir}`, ...extra],
                    env,
                );
            const uninstall = (dir: string) =>
                run(
                    path.join(dir, 'unins000.exe'),
                    ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'],
                    env,
                );
            const wantedOf = (dir: string) =>
                z
                    .object({
                        installId: z.string(),
                        ids: z.array(z.string()),
                        byDefault: z.literal(true).optional(),
                    })
                    .parse(
                        JSON.parse(fs.readFileSync(path.join(dir, 'plugins-wanted.json'), 'utf8')),
                    );
            const rawOf = (dir: string) => fs.readFileSync(path.join(dir, 'plugins-wanted.json'));
            /* the daemon's record, found under the data folder (installed.json) */
            const chosenOf = () => {
                const found = (function look(folder: string, depth: number): string | null {
                    if (!fs.existsSync(folder) || depth > 3) return null;
                    for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
                        const at = path.join(folder, e.name);
                        if (e.isFile() && e.name === 'installed.json') return at;
                        const inner = e.isDirectory() ? look(at, depth + 1) : null;
                        if (inner !== null) return inner;
                    }
                    return null;
                })(path.join(home, '.local', 'share', 'mabel'), 0);
                expect(found, 'installed.json after a start').not.toBeNull();
                return z
                    .object({
                        chosen: z.object({ installId: z.string(), ids: z.array(z.string()) }),
                    })
                    .parse(JSON.parse(fs.readFileSync(found ?? '', 'utf8'))).chosen;
            };
            const startAndStop = async (dir: string) => {
                const windows = process.env.SystemRoot;
                if (!windows) throw new Error('no SystemRoot in the environment');
                spawn(
                    path.join(windows, 'SysWOW64', 'cmd.exe'),
                    ['/d', '/c', path.join(dir, 'Mabel.cmd'), '--open'],
                    { env, cwd: dir, stdio: 'ignore', detached: true },
                ).unref();
                expect(await answers(port, START_BUDGET_MS)).toBe(true);
                /* the choice is read at the start (PLUGINS-61): let it be written */
                expect(
                    await waitFor(() => {
                        try {
                            return chosenOf().installId.length > 0;
                        } catch {
                            /* Recovered: not written yet, the wait asks again */
                            return false;
                        }
                    }),
                ).toBe(true);
                stopIn(dir);
                expect(await waitFor(() => nodesOf(dir) === '0')).toBe(true);
            };

            try {
                /* a fresh install: every plugin of the index, as the default; a start records it */
                const a = dirOf('a');
                expect(install(a)).toBe(0);
                const fresh = wantedOf(a);
                expect(fresh.ids).toEqual(index);
                expect(fresh.byDefault).toBe(true);
                await startAndStop(a);
                expect(chosenOf()).toEqual({ installId: fresh.installId, ids: index });

                /* a silent reinstall with no choice: the file is left as it was */
                const before = rawOf(a);
                expect(install(a)).toBe(0);
                expect(rawOf(a).equals(before)).toBe(true);

                /* /PLUGINS=none: no id, a new installId, and no default mark */
                expect(install(a, '/PLUGINS=none')).toBe(0);
                const none = wantedOf(a);
                expect(none.ids).toEqual([]);
                expect(none.installId).not.toBe(fresh.installId);
                expect(none.byDefault).toBeUndefined();

                /* /PLUGINS=<a list>: those, in that order */
                expect(install(a, `/PLUGINS=${second},${first}`)).toBe(0);
                const some = wantedOf(a);
                expect(some.ids).toEqual([second, first]);
                expect(some.installId).not.toBe(none.installId);
                expect(uninstall(a)).toBe(0);
                expect(await waitFor(() => !keyThere())).toBe(true);

                /* a list the installer does not hold, an id twice, an empty one: status exactly 1
                 * (-1 is the timeout of a hang), nothing installed */
                for (const bad of ['nosuch', `${first},${first}`, `${first},nosuch`, '']) {
                    const dir = dirOf(`bad-${bad.replaceAll(',', '_') || 'empty'}`);
                    expect(install(dir, `/PLUGINS=${bad}`), `/PLUGINS=${bad}`).toBe(1);
                    expect(fs.existsSync(dir), `/PLUGINS=${bad}`).toBe(false);
                    expect(keyThere()).toBe(false);
                }

                /* a plain Install after an uninstall that kept the data: the choice the player
                 * made stays, though app\ was gone and the installer wrote "all" by default */
                const c = dirOf('c');
                expect(install(c, `/PLUGINS=${first}`)).toBe(0);
                await startAndStop(c);
                const made = chosenOf();
                expect(made.ids).toEqual([first]);
                expect(uninstall(c)).toBe(0);
                expect(await waitFor(() => !keyThere())).toBe(true);
                expect(install(c)).toBe(0);
                const again = wantedOf(c);
                expect(again.ids).toEqual(index);
                expect(again.byDefault).toBe(true);
                await startAndStop(c);
                expect(chosenOf()).toEqual(made);
            } finally {
                for (const name of fs.readdirSync(work)) {
                    const unins = path.join(work, name, 'unins000.exe');
                    if (fs.existsSync(unins))
                        run(
                            unins,
                            ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/REMOVEDATA'],
                            env,
                        );
                }
                fs.rmSync(work, { recursive: true, force: true });
            }
        },
    );

    it(
        'UNINSTALL-07, UNINSTALL-05, INSTALLER-13: Mabel uninstalls itself from its own page: stopped, removed, the data kept or deleted as asked, the certificates gone either way',
        { timeout: 600_000 },
        async () => {
            const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-page-uninstall-'));
            const dir = path.join(work, 'Mabel');
            const home = path.join(work, 'home');
            const tls = path.join(home, '.config', 'mabel', 'tls');
            /* its own TEMP, so the uninstaller copy it waits for is this test's */
            const temp = path.join(work, 'temp');
            fs.mkdirSync(home);
            fs.mkdirSync(temp);
            const port = await freePort();
            const env = {
                ...process.env,
                TEMP: temp,
                TMP: temp,
                USERPROFILE: home,
                MABEL_PORT: String(port),
                MABEL_OPEN_PAGE: '0',
                MABEL_DISC: '',
                MABEL_NETCMD_DISC: '',
            };
            const windows = process.env.SystemRoot;
            if (!windows) throw new Error('no SystemRoot in the environment');
            const otherNode = path.join(work, 'other', 'app', 'Mabel.exe');
            fs.mkdirSync(path.dirname(otherNode), { recursive: true });
            fs.copyFileSync(process.execPath, otherNode);
            let other: ReturnType<typeof spawn> | undefined;

            try {
                for (const keepData of [false, true]) {
                    expect(
                        run(
                            INSTALLER ?? '',
                            ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/DIR=${dir}`],
                            env,
                        ),
                    ).toBe(0);
                    fs.mkdirSync(tls, { recursive: true });
                    fs.writeFileSync(path.join(tls, 'authority.key'), 'a key');
                    /* a file in each data folder, so "kept" and "deleted" are seen for each */
                    const seeds = DATA_FOLDERS.map(parts => path.join(home, ...parts, 'seed.txt'));
                    for (const seed of seeds) {
                        fs.mkdirSync(path.dirname(seed), { recursive: true });
                        fs.writeFileSync(seed, 'data');
                    }
                    /* started as Finish starts it, from its folder, so the uninstaller must not
                     * be left holding the folder or Mabel.log (UNINSTALL-05) */
                    spawn(
                        path.join(windows, 'SysWOW64', 'cmd.exe'),
                        ['/d', '/c', path.join(dir, 'Mabel.cmd'), '--open'],
                        { env, cwd: dir, stdio: 'ignore', detached: true },
                    ).unref();
                    expect(await answers(port, START_BUDGET_MS)).toBe(true);
                    other = spawn(otherNode, ['-e', 'setInterval(() => {}, 1000)'], {
                        stdio: 'ignore',
                    });

                    const foldersBefore = uninstallerFolders(temp);
                    /* as Mabel's own page on this PC sends it: loopback, a loopback Host,
                     * JSON, no Origin */
                    const page = await postUninstall(port, { keepData });
                    expect(page, `keepData ${keepData}`).toEqual({
                        status: 202,
                        body: { kind: 'started' },
                    });
                    expect(await waitFor(() => nodesOf(dir) === '0', 120_000)).toBe(true);
                    expect(await waitFor(() => !keyThere(), 120_000)).toBe(true);
                    expect(
                        await waitFor(() => !fs.existsSync(path.join(dir, 'unins000.exe'))),
                    ).toBe(true);
                    expect(fs.existsSync(path.join(dir, 'app'))).toBe(false);
                    expect(other.exitCode).toBeNull();
                    other.kill();
                    /* the certificates and the data go after unins000.exe: read them once this
                     * uninstall's copy, run from this test's TEMP, has ended */
                    const ours = uninstallerFolders(temp).filter(n => !foldersBefore.includes(n));
                    expect(ours).toHaveLength(1);
                    const copy = path.join(temp, String(ours[0]));
                    expect(await waitFor(() => uninstallerEnded(copy), 120_000)).toBe(true);
                    expect(fs.existsSync(tls)).toBe(false);
                    expect(fs.existsSync(path.join(home, LEFT_BEHIND))).toBe(false);
                    if (keepData) {
                        for (const seed of seeds) expect(fs.existsSync(seed), seed).toBe(true);
                    } else {
                        /* the folder goes too, its log with it: nothing held it */
                        expect(await waitFor(() => !fs.existsSync(dir))).toBe(true);
                        for (const parts of DATA_FOLDERS)
                            expect(fs.existsSync(path.join(home, ...parts))).toBe(false);
                    }
                }
            } finally {
                /* a failed run leaves no Mabel, Apps list entry or process behind */
                other?.kill();
                if (keyThere())
                    run(
                        path.join(dir, 'unins000.exe'),
                        ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/REMOVEDATA'],
                        env,
                    );
                fs.rmSync(work, { recursive: true, force: true });
            }
        },
    );
    it(
        'INSTALLER-14: a certificate folder another program holds open stays, and the uninstall says so in a note in the home folder; a later clean uninstall takes the note away',
        { timeout: 600_000 },
        async () => {
            const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-held-tls-'));
            const dir = path.join(work, 'Mabel');
            const home = path.join(work, 'home');
            const tls = path.join(home, '.config', 'mabel', 'tls');
            const key = path.join(tls, 'authority.key');
            const note = path.join(home, LEFT_BEHIND);
            fs.mkdirSync(home);
            /* its own TEMP, so the uninstaller copy it waits for is this test's */
            const temp = path.join(work, 'temp');
            fs.mkdirSync(temp);
            const env = { ...process.env, USERPROFILE: home, TEMP: temp, TMP: temp };
            /* the flags Mabel's own page sends (data kept) */
            const silent = uninstallArgs(true);
            const installFlags = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'];
            let holder: ReturnType<typeof spawn> | undefined;
            try {
                expect(run(INSTALLER ?? '', [...installFlags, `/DIR=${dir}`], env)).toBe(0);
                fs.mkdirSync(tls, { recursive: true });
                fs.writeFileSync(key, 'a key');
                /* a program that opened the key and lets no one delete it */
                holder = spawn(
                    'powershell.exe',
                    [
                        '-NoProfile',
                        '-Command',
                        `$f = [IO.File]::Open('${key}', 'Open', 'Read', 'None'); Write-Output held; Start-Sleep -Seconds 600`,
                    ],
                    { stdio: ['ignore', 'pipe', 'ignore'] },
                );
                let said = '';
                holder.stdout?.on('data', (d: Buffer) => (said += d.toString()));
                expect(await waitFor(() => said.includes('held'), 60_000)).toBe(true);

                const before = uninstallerFolders(temp);
                expect(run(path.join(dir, 'unins000.exe'), silent, env)).toBe(0);
                expect(await waitFor(() => !keyThere())).toBe(true);
                /* the note names the folder and why it matters; the key is still there, still held */
                expect(await waitFor(() => fs.existsSync(note))).toBe(true);
                const said1 = fs.readFileSync(note, 'utf8');
                expect(said1).toContain(tls);
                expect(said1).toContain('trusted by every phone or computer');
                expect(fs.existsSync(key)).toBe(true);
                expect(holder.exitCode).toBeNull();
                /* this uninstall's own copy has ended before the next install */
                const ours = uninstallerFolders(temp).filter(n => !before.includes(n));
                expect(ours).toHaveLength(1);
                expect(
                    await waitFor(
                        () => uninstallerEnded(path.join(temp, String(ours[0]))),
                        120_000,
                    ),
                ).toBe(true);

                /* released, and installed and uninstalled again: gone, and the note with it */
                holder.kill();
                holder = undefined;
                expect(await waitFor(() => !fs.existsSync(path.join(dir, 'unins000.exe')))).toBe(
                    true,
                );
                expect(run(INSTALLER ?? '', [...installFlags, `/DIR=${dir}`], env)).toBe(0);
                expect(run(path.join(dir, 'unins000.exe'), silent, env)).toBe(0);
                expect(await waitFor(() => !fs.existsSync(tls))).toBe(true);
                expect(await waitFor(() => !fs.existsSync(note))).toBe(true);
            } finally {
                if (holder) {
                    /* released before the folder goes, so a failed case shows its own assertion
                     * and not an EBUSY from the cleanup */
                    const ended = new Promise<void>(r => holder?.once('exit', () => r()));
                    holder.kill();
                    await ended;
                }
                if (keyThere()) run(path.join(dir, 'unins000.exe'), [...uninstallArgs(false)], env);
                fs.rmSync(work, { recursive: true, force: true, maxRetries: 10 });
            }
        },
    );
    it(
        'UPDATES-27, UPDATES-21, UPDATES-24, UPDATES-25, UPDATES-37, UPDATES-38: a staged build that exits at once is put back by the real launcher and recorded by the real daemon, the next start runs the version installed, and a staged build that starts ends its trial and stays',
        { timeout: 600_000 },
        async () => {
            const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-put-back-'));
            const dir = path.join(work, 'Mabel');
            const home = path.join(work, 'home');
            fs.mkdirSync(home);
            const port = await freePort();
            const env = {
                ...process.env,
                USERPROFILE: home,
                MABEL_PORT: String(port),
                MABEL_OPEN_PAGE: '0',
                MABEL_DISC: '',
                MABEL_NETCMD_DISC: '',
            };
            const update = path.join(dir, 'update');
            const start = () =>
                spawn('cmd.exe', ['/d', '/c', path.join(dir, 'Mabel.cmd')], {
                    env,
                    cwd: dir,
                    stdio: 'ignore',
                    detached: true,
                }).unref();
            const state = (): unknown =>
                JSON.parse(fs.readFileSync(path.join(update, 'state.json'), 'utf8'));
            /* this start's lines: a launcher still closing may keep the last log going */
            const said = () => {
                const log = fs.readFileSync(path.join(dir, 'Mabel.log'), 'utf8');
                return log.slice(log.lastIndexOf('Mabel is starting'));
            };
            const stopped = async () => {
                stopIn(dir);
                expect(await waitFor(() => nodesOf(dir) === '0')).toBe(true);
                expect(await waitFor(() => said().includes('Mabel has stopped'))).toBe(true);
            };
            try {
                expect(
                    run(
                        INSTALLER ?? '',
                        ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/DIR=${dir}`],
                        env,
                    ),
                ).toBe(0);
                const installed = fs.readFileSync(path.join(dir, 'app', 'mabel.mjs'));
                /* the version Setup wrote: the one that runs (UPDATES-37, 38) */
                const running = displayVersion();
                expect(running).toMatch(/^\d+\.\d+\.\d+/);
                /* a build the updater handed over (UPDATES-15) that exits at once */
                const sha = 'a'.repeat(64);
                const staged = { version: '99.0.0', manifestSha256: sha, notes: 'Broken.' };
                fs.mkdirSync(path.join(update, 'next'), { recursive: true });
                fs.copyFileSync(
                    path.join(dir, 'app', 'Mabel.exe'),
                    path.join(update, 'next', 'Mabel.exe'),
                );
                fs.writeFileSync(path.join(update, 'next', 'mabel.mjs'), 'process.exit(3);\n');
                fs.writeFileSync(
                    path.join(update, 'state.json'),
                    JSON.stringify({
                        format: 1,
                        on: true,
                        statement: null,
                        lastCheckAt: null,
                        outcome: { kind: 'ready', version: '99.0.0', notes: 'Broken.' },
                        staged,
                        handedOver: sha,
                        newestRun: null,
                        holdThrough: null,
                    }),
                );

                start();
                expect(await answers(port, START_BUDGET_MS)).toBe(true);
                expect(fs.readFileSync(path.join(dir, 'app', 'mabel.mjs'))).toEqual(installed);
                expect(
                    await waitFor(
                        () => !fs.existsSync(path.join(update, 'put-back')),
                        START_BUDGET_MS,
                    ),
                ).toBe(true);
                expect(state()).toMatchObject({
                    on: true,
                    outcome: { kind: 'put-back', version: '99.0.0' },
                    staged: null,
                    holdThrough: '99.0.0',
                });
                /* the daemon removes the note first and the failed build's folder after it
                 * (put-back.ts clearPutBack), and a folder takes longer to remove on Windows: wait
                 * for the folders too, never read them the moment the note is gone */
                for (const left of ['trial', 'failed', 'next', 'previous'])
                    expect(
                        await waitFor(
                            () => !fs.existsSync(path.join(update, left)),
                            START_BUDGET_MS,
                        ),
                        left,
                    ).toBe(true);
                expect(said()).toMatch(/The update didn't start \(exit code 3,/);
                expect(said()).toMatch(/The build before it was put back\./);
                /* UPDATES-38: the build that didn't start wrote nothing; the entry keeps the
                 * version that runs */
                expect(displayVersion()).toBe(running);

                /* stopped, and started again: the version installed, no trial, nothing put back */
                await stopped();
                start();
                expect(await answers(port, START_BUDGET_MS)).toBe(true);
                expect(fs.readFileSync(path.join(dir, 'app', 'mabel.mjs'))).toEqual(installed);
                expect(said()).not.toMatch(
                    /The update didn't start|The build before it was put back/,
                );
                expect(state()).toMatchObject({
                    outcome: { kind: 'put-back', version: '99.0.0' },
                    holdThrough: '99.0.0',
                });
                await stopped();

                /* a build that starts: the real daemon ends its trial, and it stays (UPDATES-24) */
                fs.cpSync(path.join(dir, 'app'), path.join(update, 'next'), {
                    recursive: true,
                });
                fs.writeFileSync(path.join(update, 'next', 'staged-copy.txt'), 'staged');
                /* UPDATES-37: an entry left at an older number (as an update left it) */
                expect(
                    run('reg.exe', [
                        'add',
                        UNINSTALL_KEY,
                        '/v',
                        'DisplayVersion',
                        '/t',
                        'REG_SZ',
                        '/d',
                        '0.0.1',
                        '/f',
                    ]),
                ).toBe(0);
                start();
                expect(await answers(port, START_BUDGET_MS)).toBe(true);
                expect(fs.existsSync(path.join(dir, 'app', 'staged-copy.txt'))).toBe(true);
                expect(
                    await waitFor(
                        () => !fs.existsSync(path.join(update, 'trial')),
                        START_BUDGET_MS,
                    ),
                ).toBe(true);
                /* the confirmed start puts the version that runs in the Apps list */
                expect(await waitFor(() => displayVersion() === running, START_BUDGET_MS)).toBe(
                    true,
                );
                await stopped();
                expect(fs.existsSync(path.join(dir, 'app', 'staged-copy.txt'))).toBe(true);
                for (const left of ['trial', 'failed', 'put-back'])
                    expect(fs.existsSync(path.join(update, left)), left).toBe(false);
                expect(said()).not.toMatch(/The update didn't start/);
            } finally {
                if (keyThere())
                    run(
                        path.join(dir, 'unins000.exe'),
                        ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/REMOVEDATA'],
                        env,
                    );
                fs.rmSync(work, {
                    recursive: true,
                    force: true,
                    maxRetries: 10,
                    retryDelay: 500,
                });
            }
        },
    );
});

/* POST /api/uninstall as the PC's own page sends it, with no Origin (a tool's request) */
function postUninstall(port: number, body: unknown): Promise<{ status: number; body: unknown }> {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: '127.0.0.1',
                port,
                method: 'POST',
                path: '/api/uninstall',
                agent: false,
                headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json' },
            },
            res => {
                let text = '';
                res.on('data', (c: Buffer) => (text += c.toString('utf8')));
                res.on('end', () =>
                    resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) as unknown }),
                );
            },
        );
        req.on('error', reject);
        req.end(JSON.stringify(body));
    });
}
