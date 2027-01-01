import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    isccArgs,
    pluginsInclude,
    readPluginOffer,
    readOffer,
} from '../tools/package-windows-installer.mjs';
import { installerOffer } from '../packages/daemon/src/install/installer-offer.js';
import { KNOWN_PLUGINS } from '../packages/daemon/src/install/known-plugins.js';

/*
 * The Windows installer's plugin choice (docs/specs/plugins-separate.md, PLUGINS-80 to
 * 84). Inno Setup runs only on Windows: the script's text and the build tool are checked here,
 * and the real installer by the maintainer's Windows run (the report of the change lists it).
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const ISS = fs.readFileSync(path.join(ROOT, 'deploy/windows/Mabel.iss'), 'utf8');
const SPEC = fs.readFileSync(path.join(ROOT, 'docs/specs/plugins-separate.md'), 'utf8');

/* one Pascal routine, from its header to its closing `end;` at the start of a line */
function routine(header: string): string {
    const start = ISS.indexOf(header);
    if (start < 0) throw new Error(`no ${header}`);
    return ISS.slice(start, ISS.indexOf('\nend;', start));
}

describe('PLUGINS-82: the welcome page and the Plugins page', () => {
    it('PLUGINS-03, PLUGINS-82: the welcome page says what Install adds and what Advanced install lets you leave out', () => {
        expect(ISS).toContain(
            "Install also adds Mabel's game plugins; Advanced install lets you leave some out, and you can see what each may do in Settings > Plugins.",
        );
    });

    it('PLUGINS-04, PLUGINS-82: a Plugins page after the desktop-icon page, only on Advanced install, and not when the offer is empty', () => {
        expect(routine('procedure MakePluginsPage')).toMatch(
            /CreateCustomPage\(wpSelectTasks, 'Game plugins'/,
        );
        expect(routine('procedure InitializeWizard')).toMatch(/MakePluginsPage\(\)/);
        const skip = routine('function ShouldSkipPage');
        expect(skip).toMatch(/PageID = PluginsPage\.ID/);
        expect(skip).toMatch(/not AdvancedInstall/);
        expect(skip).toMatch(/GetArrayLength\(OfferedIds\) = 0/);
    });

    it('PLUGINS-04, PLUGINS-82: one tickbox per plugin, ticked, with its games and each permission line, and Select none and Select all', () => {
        const wizard = routine('procedure MakePluginsPage');
        expect(wizard).toMatch(
            /AddCheckBox\(OfferedNames\[I\], '', 0, True, True, False, True, nil\)/,
        );
        /* TNewCheckListBox has AddGroup, not AddText (the compiler refused AddText); the real
         * proof is the installer compiling and running in CI's Windows job (windows-installer.test.ts) */
        expect(wizard).toMatch(/AddGroup\('Games: ' \+ OfferedGames\[I\], '', 1, nil\)/);
        expect(wizard).toMatch(/AddGroup\(PermText\[J\], '', 1, nil\)/);
        expect(ISS).not.toMatch(/\.AddText\(/);
        expect(ISS).toContain("Caption := 'Select none'");
        expect(ISS).toContain("Caption := 'Select all'");
    });

    it('PLUGINS-82: the page is made at build time from the offer: the script includes it, and fetches nothing', () => {
        expect(ISS).toMatch(/#ifndef PluginsInclude\r?\n\s*#error/);
        expect(ISS).toMatch(/#include PluginsInclude/);
        expect(ISS).not.toMatch(/\bhttps?:\/\/(?!github\.com\/(mabelguide|jrsoftware))/);
        expect(ISS).not.toMatch(/\bDownloadTemporaryFile|TDownloadWizardPage|CreateDownloadPage/);
    });
});

describe('PLUGINS-83: the installer writes plugins-wanted.json', () => {
    it('PLUGINS-05, PLUGINS-83: beside the install, outside app\\, with a new installId and the ticked ids', () => {
        const write = routine('procedure WritePluginsChoice');
        expect(write).toMatch(/\{app\}\\' \+ PLUGINS_FILE|\{app\}\\plugins-wanted\.json/);
        expect(write).toMatch(/"installId": "/);
        expect(write).toMatch(/"ids": \[/);
        expect(routine('function NewInstallId')).toMatch(/GetSHA256OfString/);
        expect(routine('procedure CurStepChanged')).toMatch(
            /CurStep = ssPostInstall then[\s\S]*WritePluginsChoice/,
        );
    });

    it("PLUGINS-03, PLUGINS-05, PLUGINS-83: written on a first install, on the page's choice, or with /PLUGINS=; a plain update writes nothing", () => {
        const choice = routine('function PluginsChoiceToWrite');
        expect(choice).toMatch(/if PluginsParam\(Value\) then/);
        expect(choice).toMatch(/else if AdvancedInstall then/);
        expect(choice).toMatch(/else if FirstInstall then/);
        expect(choice).toMatch(/else\s+Result := False/);
        /* the default "all" is marked, so the daemon never lets it replace a recorded choice */
        expect(choice).toMatch(/ByDefault := True;\s+for I/);
        expect(routine('procedure WritePluginsChoice')).toMatch(/"byDefault": true/);
        /* a script that compiles calls no identifier it does not declare */
        expect(ISS).toMatch(
            /function GetTickCount\(\): Longint;\s+external 'GetTickCount@kernel32\.dll stdcall'/,
        );
        expect(choice).not.toMatch(/SplitIds\(Value\)\[/);
        expect(routine('function PrepareToInstall')).toMatch(
            /FirstInstall := not DirExists\(AddBackslash\(WizardDirValue\) \+ 'app'\)/,
        );
    });

    it('PLUGINS-83: /PLUGINS=<ids> or none, every id checked against the offer before anything is written', () => {
        const param = routine('function PluginsParamProblem');
        expect(routine('function PluginsParam(')).toMatch(/'\/PLUGINS='/);
        expect(param).toMatch(/CompareText\(Value, 'none'\)/);
        expect(param).toMatch(/OfferedHolds/);
        const setup = routine('function InitializeSetup');
        expect(setup).toMatch(/PluginsParamProblem\(\)/);
        expect(setup).toMatch(/Result := False/);
        /* a bad list must not wait for an answer a silent install cannot give */
        expect(setup).toMatch(/SuppressibleMsgBox\(Problem, mbError, MB_OK, IDOK\)/);
        expect(setup).not.toMatch(/[^e]MsgBox\(Problem/);
        /* an empty /PLUGINS= is refused, not "none" */
        expect(param).toMatch(/Trim\(Value\) = ''/);
        /* given, the page is not shown */
        expect(routine('function ShouldSkipPage')).toMatch(/PluginsParam\(Given\)/);
        /* the message names the ids the offer does hold */
        expect(ISS).toMatch(/Mabel''s installer holds: /);
    });

    it("PLUGINS-83: the uninstaller removes the file, and the zip's own is never copied over the installer's", () => {
        expect(ISS).toMatch(/Type: files; Name: "\{app\}\\plugins-wanted\.json"/);
        const files = ISS.split(/\r?\n/).find(l => l.startsWith('Source: "{#SourceDir}\\*"'));
        expect(files).toMatch(/Excludes: "[^"]*plugins-wanted\.json/);
    });

    it('PLUGINS-83: a plugin written to the file without the ids being offered is impossible: the ids come from the offer', () => {
        expect(routine('function PluginsChoiceToWrite')).toMatch(/OfferedIds\[/);
    });
});

describe('PLUGINS-84: the offer, and the include made from it', () => {
    const offer = [
        { id: 'demo', name: "Demo's Game", games: ['One', 'Two'], permissions: ['Reads One'] },
        { id: 'other', name: 'Other', games: [], permissions: [] },
    ];

    it('PLUGINS-84: each plugin is an AddOffered call, its permission lines after it, a quote doubled', () => {
        const text = pluginsInclude(offer);
        expect(text.charCodeAt(0)).toBe(0xfeff);
        expect(text).toContain("AddOffered('demo', 'Demo''s Game', 'One, Two');");
        expect(text).toContain("AddOfferedPermission('Reads One');");
        expect(text).toContain("AddOffered('other', 'Other', '');");
        expect(text).toMatch(/procedure LoadOffer\(\);\r?\nbegin/);
    });

    it("PLUGINS-84: a plugin's file lines are in the page with its permission lines, quotes doubled", () => {
        const text = pluginsInclude([
            {
                id: 'a',
                name: 'A',
                games: ['G'],
                permissions: ['Read a'],
                files: ['Read, to build maps, from these folders:', "~/Games/it's: a.json"],
            },
        ]);
        expect(text).toContain("AddOfferedPermission('Read, to build maps, from these folders:');");
        expect(text).toContain("AddOfferedPermission('~/Games/it''s: a.json');");
    });

    it('PLUGINS-84: an empty offer is an empty routine, never "all"', () => {
        expect(pluginsInclude([])).toMatch(/procedure LoadOffer\(\);\r?\nbegin\r?\nend;/);
    });

    it.each([
        ['an id that is not a plugin id', [{ ...offer[0], id: 'No Such!' }]],
        ['a line break in a name', [{ ...offer[0], name: 'a\nb' }]],
        ['a preprocessor opener in a permission', [{ ...offer[0], permissions: ['x {#y}'] }]],
        ['an id twice', [offer[0], offer[0]]],
        ['a name that is not text', [{ ...offer[0], name: 3 }]],
    ])('PLUGINS-84: %s is refused', (_name, bad) => {
        expect(() => readOffer(JSON.stringify(bad))).toThrow();
    });

    it("PLUGINS-84: the offer is read from the unpacked build's own `installer-offer` output", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-offer-'));
        fs.mkdirSync(path.join(dir, 'app'));
        fs.writeFileSync(
            path.join(dir, 'app', 'mabel.mjs'),
            `if (process.argv[2] !== 'installer-offer') process.exit(3);\nconsole.log(${JSON.stringify(JSON.stringify(offer))});\n`,
        );
        expect(readPluginOffer(dir, execFileSync)).toEqual(offer);
        fs.rmSync(dir, { recursive: true });
    });

    it("PLUGINS-84: the real index's offer passes the packager's checks and fills the include", () => {
        const real = installerOffer(KNOWN_PLUGINS);
        expect(real.length).toBeGreaterThan(0);
        expect(readOffer(JSON.stringify(real))).toEqual(real);
        for (const p of real) expect(pluginsInclude(real)).toContain(`AddOffered('${p.id}'`);
    });

    it('PLUGINS-84: the compiler is given the include', () => {
        expect(
            isccArgs({
                version: '2.4.0',
                sourceDir: 'S',
                outDir: 'O',
                script: 'G.iss',
                pluginsInclude: 'P.inc',
            }),
        ).toEqual([
            '/Q',
            '/DAppVersion=2.4.0',
            '/DSourceDir=S',
            '/DPluginsInclude=P.inc',
            '/OO',
            'G.iss',
        ]);
    });
});

describe('the spec holds what is built', () => {
    it.each(['PLUGINS-80', 'PLUGINS-81', 'PLUGINS-82', 'PLUGINS-83', 'PLUGINS-84'])(
        '%s is a bold criterion',
        id => {
            expect(SPEC).toContain(`- **${id}**`);
        },
    );
});
