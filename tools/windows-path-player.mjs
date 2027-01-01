/*
 * An ordinary account on a throwaway Windows machine, and the windows it has open
 * (docs/specs/windows.md, WINDOWS-33): programs are started as that account, read through
 * Windows' own accessibility interface, and pressed with the mouse.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLAYER = 'mabelplayer';
const POWERSHELL_MS = 120_000;
/* for this run only, and never printed */
const password = `Aa1!${randomBytes(18).toString('base64url')}`;

const AUTOMATION = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
$every = [System.Windows.Automation.Condition]::TrueCondition
function WindowsOf($name) {
    $ids = @(Get-Process | Where-Object { $_.ProcessName -like $name } | ForEach-Object { $_.Id })
    @([System.Windows.Automation.AutomationElement]::RootElement.FindAll('Children', $every)) |
        Where-Object { $ids -contains $_.Current.ProcessId }
}
function PartsOf($window) { @($window.FindAll('Descendants', $every)) }
function Plain($text) { ($text -replace '&', '').Trim() }
`;

const settingsFor = values => ({
    timeout: POWERSHELL_MS,
    env: { ...process.env, WINPATH_PLAYER: PLAYER, WINPATH_PASSWORD: password, ...values },
});
const commandOf = script => [
    '-NoProfile',
    '-Command',
    `$ErrorActionPreference = 'Stop'\n${script}`,
];

const powershell = (script, values) =>
    execFileSync('powershell.exe', commandOf(script), {
        encoding: 'utf8',
        ...settingsFor(values),
    }).trim();

/* What PowerShell starts here keeps its output open for as long as it runs, so waiting for a pipe to
 * close would wait for Setup to be finished: it writes to a file instead. */
function powershellThatStarts(script, values) {
    const said = path.join(os.tmpdir(), `windows-path-start-${randomBytes(6).toString('hex')}.txt`);
    const file = fs.openSync(said, 'wx');
    const ended = spawnSync('powershell.exe', commandOf(script), {
        stdio: ['ignore', file, file],
        ...settingsFor(values),
    });
    fs.closeSync(file);
    if (ended.status !== 0)
        throw new Error(
            `could not start ${values.WINPATH_FILE} (${ended.error ?? ended.status}): ${fs.readFileSync(said, 'utf8')}`,
        );
}

/** Where that account's own things are, once it has started a program: beside this account's. */
export function placesOfPlayer() {
    const home = path.join(path.dirname(os.homedir()), PLAYER);
    return { home, app: path.join(home, 'AppData', 'Local', 'Programs', 'Mabel') };
}

/** Makes the account: in "Users" alone, so it has no administrator's rights. Returns its groups, asked
 * of the account itself: a group whose members can't be listed would otherwise be missed. */
export function makePlayer() {
    const groups = powershell(`
$secret = ConvertTo-SecureString $env:WINPATH_PASSWORD -AsPlainText -Force
New-LocalUser -Name $env:WINPATH_PLAYER -Password $secret | Out-Null
Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $env:WINPATH_PLAYER
$account = [ADSI]"WinNT://$env:COMPUTERNAME/$env:WINPATH_PLAYER,user"
@($account.psbase.Invoke('Groups') | ForEach-Object { $_.GetType().InvokeMember('Name', 'GetProperty', $null, $_, $null) }) -join ', '
`);
    if (groups !== 'Users')
        throw new Error(`the account is not in "Users" alone, but in: ${groups || 'none'}`);
    return groups;
}

/** Starts a program as that account, as a double click on it would. */
export const startAsPlayer = (file, parameters = '') =>
    powershellThatStarts(
        `
$secret = ConvertTo-SecureString $env:WINPATH_PASSWORD -AsPlainText -Force
$player = New-Object System.Management.Automation.PSCredential("$env:COMPUTERNAME\\$env:WINPATH_PLAYER", $secret)
$more = @{}
if ($env:WINPATH_PARAMETERS) { $more.ArgumentList = $env:WINPATH_PARAMETERS }
Start-Process -FilePath $env:WINPATH_FILE -Credential $player -LoadUserProfile -WorkingDirectory $env:PUBLIC @more
`,
        { WINPATH_FILE: file, WINPATH_PARAMETERS: parameters },
    );

/* PowerShell gives an empty list as one null */
const listFrom = text => JSON.parse(text).filter(entry => entry !== null);

/** What the windows of a program show: each part's kind, words, and whether it is ticked. */
const readParts = program =>
    listFrom(
        powershell(
            `${AUTOMATION}
$parts = foreach ($window in WindowsOf $env:WINPATH_PROGRAM) {
    foreach ($part in @($window) + @(PartsOf $window)) {
        $toggle = $null
        $ticked = $null
        if ($part.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$toggle)) {
            $ticked = $toggle.Current.ToggleState -eq 'On'
        }
        [pscustomobject]@{
            kind = $part.Current.ControlType.ProgrammaticName -replace '^ControlType\\.', ''
            words = Plain $part.Current.Name
            ticked = $ticked
        }
    }
}
ConvertTo-Json -Compress -InputObject @($parts)
`,
            { WINPATH_PROGRAM: program },
        ),
    );

/** `readParts`, or an empty list while the window changes under the reader, saying what went wrong. */
export function partsOf(program) {
    try {
        return readParts(program);
    } catch (error) {
        /* Recovered: a page that closes while it is read; every caller asks again within its own budget */
        console.log(`the window could not be read: ${String(error.stderr ?? error).slice(0, 300)}`);
        return [];
    }
}

/** Whether a program is running at all. */
export const isOpen = program =>
    powershell(
        '@(Get-Process | Where-Object { $_.ProcessName -like $env:WINPATH_PROGRAM }).Count',
        {
            WINPATH_PROGRAM: program,
        },
    ) !== '0';

const MOUSE = `
Add-Type -Namespace Winpath -Name Mouse -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, System.UIntPtr extra);
'@
$place = $button.Current.BoundingRectangle
$middle = New-Object System.Windows.Point ($place.X + $place.Width / 2), ($place.Y + $place.Height / 2)
$there = [System.Windows.Automation.AutomationElement]::FromPoint($middle)
if ($there.Current.ProcessId -ne $button.Current.ProcessId) { throw "$env:WINPATH_WORDS is covered by $($there.Current.Name)" }
[Winpath.Mouse]::SetCursorPos([int]$middle.X, [int]$middle.Y) | Out-Null
[Winpath.Mouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
[Winpath.Mouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
`;

/* the press a screen reader or voice control gives: a message it waits on (INSTALLER-16) */
const READER = `
$button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
`;
const PRESSES = { mouse: MOUSE, reader: READER };

/** Presses a button of a program's window by its words, with the mouse or as a screen reader does. */
export const pressIn = (program, words, press = 'mouse') =>
    powershell(
        `${AUTOMATION}
$button = WindowsOf $env:WINPATH_PROGRAM | ForEach-Object { PartsOf $_ } |
    Where-Object { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' -and (Plain $_.Current.Name) -eq $env:WINPATH_WORDS } |
    Select-Object -First 1
if (-not $button) { throw "no button says $env:WINPATH_WORDS" }
${PRESSES[press]}`,
        { WINPATH_PROGRAM: program, WINPATH_WORDS: words },
    );

/** The boxes of a program's list, each with its words and whether it is ticked. Setup draws the list
 * itself and tells of its lines only through Windows' older accessibility interface. */
export const boxesOf = program =>
    listFrom(
        powershell(
            `${AUTOMATION}
Add-Type -ReferencedAssemblies Accessibility -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Accessibility;
public class WinpathBox { public string words; public bool ticked; }
public static class WinpathBoxes {
    [DllImport("oleacc.dll", PreserveSig = false)]
    static extern void AccessibleObjectFromWindow(IntPtr window, uint part, ref Guid kind, [MarshalAs(UnmanagedType.Interface)] out object found);
    const uint CLIENT = 0xFFFFFFFC;
    const int CHECK_BOX = 0x2C, CHECKED = 0x10;
    public static List<WinpathBox> Of(IntPtr window) {
        Guid kind = typeof(IAccessible).GUID;
        object found;
        AccessibleObjectFromWindow(window, CLIENT, ref kind, out found);
        IAccessible list = (IAccessible)found;
        List<WinpathBox> boxes = new List<WinpathBox>();
        for (int line = 1; line <= list.accChildCount; line++) {
            if (Convert.ToInt32(list.get_accRole(line)) != CHECK_BOX) continue;
            bool ticked = (Convert.ToInt32(list.get_accState(line)) & CHECKED) != 0;
            boxes.Add(new WinpathBox { words = list.get_accName(line), ticked = ticked });
        }
        return boxes;
    }
}
'@
$boxes = WindowsOf $env:WINPATH_PROGRAM | ForEach-Object { PartsOf $_ } |
    Where-Object { $_.Current.ClassName -eq 'TNewCheckListBox' -and -not $_.Current.IsOffscreen } |
    ForEach-Object { [WinpathBoxes]::Of([IntPtr]$_.Current.NativeWindowHandle) }
ConvertTo-Json -Compress -InputObject @($boxes)
`,
            { WINPATH_PROGRAM: program },
        ),
    );

/** The names of the programs that account runs. */
export const programsOfPlayer = () =>
    listFrom(
        powershell(`
$programs = Get-Process -IncludeUserName | Where-Object { $_.UserName -like "*\\$env:WINPATH_PLAYER" } |
    ForEach-Object { $_.ProcessName }
ConvertTo-Json -Compress -InputObject @($programs)
`),
    );

/** Ends that account's Mabel, where the player would quit it from a tray this desktop doesn't show. */
export const endMabel = () => powershell("Stop-Process -Name 'Mabel' -Force");

/** Whether Windows answers which programs run: the service Setup asks is switched off and on again. */
export const answerQuestions = answers =>
    powershell(
        answers
            ? 'Set-Service Winmgmt -StartupType Automatic; Start-Service Winmgmt'
            : 'Set-Service Winmgmt -StartupType Disabled; Stop-Service Winmgmt -Force',
    );

/** A picture of the whole screen. */
export const pictureOfScreen = file =>
    powershell(
        `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$picture = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
[System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
$picture.Save($env:WINPATH_PICTURE)
`,
        { WINPATH_PICTURE: file },
    );
