<#
.SYNOPSIS
    Takes back what an earlier GameSlate setup did. GameSlate needs no setup now: the installer
    (GameSlate-<version>-Setup.exe) replaces it for new testers (docs/specs/windows-installer.md),
    and GameSlate answers only this computer until Settings lets other devices connect, when
    Windows asks itself (docs/specs/network-access.md). It asks before each change and changes
    nothing you say no to.

.DESCRIPTION
    docs/specs/windows.md, WINDOWS-14, 19, 25. A normal run, only when an earlier setup turned on
    RetroArch's network commands: put retroarch.cfg's three settings back and remove the firewall
    rules that blocked RetroArch's command port. GameSlate reads RetroArch's memory directly now
    and uses neither.
    The setup no longer adds firewall rules for the phone (NETWORK-15) nor asks for the disc
    (DISC-01).
    -Undo also removes the phone's firewall rules an earlier setup added and forgets the disc it
    named, with a yes for each. -WhatIf says what it would do and changes nothing.
    Only the firewall commands run as administrator: Windows asks for each.

.EXAMPLE
    Setup-GameSlate.cmd
    Setup-GameSlate.cmd -Undo
    (the .cmd runs this script with -ExecutionPolicy Bypass: it isn't signed, WINDOWS-21)
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [switch]$Undo,
    # internal: the one firewall step this run makes, as administrator
    [ValidateSet('', 'RemoveBlock', 'RemovePhone')]
    [string]$Elevated = '',
    # for tests: define the functions and stop
    [switch]$FunctionsOnly
)

$ErrorActionPreference = 'Stop'

$Group = 'GameSlate'
# an earlier setup's rules, which blocked RetroArch's command port (WINDOWS-25)
$BlockPortRule = 'GameSlate-RetroArch-Port-Block'
$BlockProgramRule = 'GameSlate-RetroArch-Program-Block'
# an earlier setup's rules for the phone, removed by -Undo (NETWORK-15)
$PhoneAllowRule = 'GameSlate-Phone-Allow'
$PhoneBlockRule = 'GameSlate-Phone-Block-Public'
# the retroarch.cfg settings an earlier setup turned on, put back by WINDOWS-25
$CfgKeys = @('network_cmd_enable', 'network_cmd_port', 'network_cmd_bind_address')
$StateFile = Join-Path $env:USERPROFILE '.config\gameslate\windows-setup.json'
$Utf8 = New-Object System.Text.UTF8Encoding $false

# ---- pure parts (tested through powershell.exe: tests/windows-setup.test.ts) ----

# The value a cfg line gives a key, unquoted, or $null when no line does (the last line wins).
function Get-CfgValue([string]$Text, [string]$Key) {
    $value = $null
    $pattern = '^\s*' + [regex]::Escape($Key) + '\s*=\s*"?([^"]*)"?\s*$'
    foreach ($line in ($Text -split "`r?`n")) {
        $m = [regex]::Match($line, $pattern)
        if ($m.Success) { $value = $m.Groups[1].Value }
    }
    return $value
}

# The cfg text with the key set to the value: its first line replaced, later ones removed, or
# one line added at the end; every other line and the line endings kept. A $null value removes
# the key's lines.
function Set-CfgValue([string]$Text, [string]$Key, $Value) {
    $newline = "`n"
    if ($Text.Contains("`r`n")) { $newline = "`r`n" }
    $endsWithNewline = $Text.EndsWith("`n")
    $lines = New-Object System.Collections.Generic.List[string]
    if ($Text.Length -gt 0) {
        $body = $Text
        if ($endsWithNewline) { $body = $Text.Substring(0, $Text.Length - $newline.Length) }
        foreach ($l in ($body -split [regex]::Escape($newline))) { $lines.Add($l) }
    }
    $pattern = '^\s*' + [regex]::Escape($Key) + '\s*='
    $out = New-Object System.Collections.Generic.List[string]
    $done = $false
    foreach ($line in $lines) {
        if ($line -match $pattern) {
            if (-not $done -and $null -ne $Value) { $out.Add("$Key = `"$Value`"") }
            $done = $true
            continue
        }
        $out.Add($line)
    }
    if (-not $done -and $null -ne $Value) { $out.Add("$Key = `"$Value`"") }
    $result = [string]::Join($newline, $out)
    if ($endsWithNewline -or (-not $done -and $null -ne $Value)) { $result += $newline }
    return $result
}

# ---- an earlier setup's RetroArch changes (WINDOWS-25; tested with Approve, Say, the firewall
# and RetroArch's processes stubbed) ----

function Read-State {
    if (Test-Path -LiteralPath $StateFile) {
        return Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
    }
    return $null
}

# What an earlier setup changed for RetroArch's network commands (its record of retroarch.cfg,
# its block rules), offered back (WINDOWS-25).
function Step-EarlierRetroArch {
    if ($null -eq (Read-State) -and -not (Test-BlockRuleThere)) { return }
    Say 'First: an earlier GameSlate setup changed RetroArch''s network command settings, or blocked their port in the firewall.'
    Say '  GameSlate now reads the game straight from RetroArch''s memory and uses neither, so they can come off.'
    Undo-EarlierRetroArch
    Say ''
}

# The settings first, then the rules: the file the record names is read before Undo-Cfg drops
# the record, so the rules stay while it has the port on.
function Undo-EarlierRetroArch {
    $state = Read-State
    $recorded = ''
    if ($null -ne $state) { $recorded = $state.cfg }
    Undo-Cfg
    Undo-Block $recorded
}

# The folders an earlier setup looked in for retroarch.cfg, but a running RetroArch's: Undo-Block
# runs only with RetroArch closed (an elevated one's folder can't be read).
function Get-RetroArchFolders {
    $places = @((Join-Path $env:APPDATA 'RetroArch'), 'C:\RetroArch-Win64', 'C:\RetroArch')
    if (${env:ProgramFiles(x86)}) { $places += Join-Path ${env:ProgramFiles(x86)} 'Steam\steamapps\common\RetroArch' }
    return , $places
}

# The retroarch.cfg files with RetroArch's network commands on: the one the record named, and
# those in the folders an earlier setup looked in (it may have changed one it no longer records).
function Find-CfgsWithPortOn([string]$RecordedCfg) {
    $cfgs = @()
    if ($RecordedCfg) { $cfgs += $RecordedCfg }
    foreach ($f in (Get-RetroArchFolders)) { $cfgs += Join-Path $f 'retroarch.cfg' }
    $on = @()
    foreach ($c in ($cfgs | Select-Object -Unique)) {
        if (-not (Test-Path -LiteralPath $c -PathType Leaf)) { continue }
        if ((Get-CfgValue ([IO.File]::ReadAllText($c)) 'network_cmd_enable') -eq 'true') { $on += $c }
    }
    return , $on
}

# The earlier setup's retroarch.cfg, or $null (and its record dropped) when that file is gone.
function Find-RecordedCfg($State) {
    if (Test-Path -LiteralPath $State.cfg -PathType Leaf) { return $State.cfg }
    Say "  The retroarch.cfg an earlier setup changed ($($State.cfg)) isn't there any more: nothing to put back."
    if (-not $WhatIfPreference) { Remove-Item -LiteralPath $StateFile }
    return $null
}

function Undo-Cfg {
    $state = Read-State
    if ($null -eq $state) { return }
    $cfg = Find-RecordedCfg $state
    if (-not $cfg) { return }
    if (-not (Approve "Put RetroArch's network command settings in $cfg back as they were before GameSlate's setup?" $cfg 'restore the three settings')) { return }
    while ((Get-RetroArchProcesses).Count -gt 0) { Read-Host '  RetroArch is open and would write over the change when it closes. Close it, then press Enter' | Out-Null }
    $text = [IO.File]::ReadAllText($cfg)
    foreach ($k in $CfgKeys) {
        if ($null -eq $state.before -or -not ($state.before.PSObject.Properties.Name -contains $k)) {
            throw "The earlier setup's record ($StateFile) has no value for $k before its change: it isn't one this setup wrote. Nothing written."
        }
        $text = Set-CfgValue $text $k $state.before.$k
    }
    if ((Get-RetroArchProcesses).Count -gt 0) { throw 'RetroArch opened again: nothing written. Close it and run this again.' }
    [IO.File]::WriteAllText($cfg, $text, $Utf8)
    Remove-Item -LiteralPath $StateFile
    Say '  Done. The backup the earlier setup made beside it (retroarch.cfg.gameslate-<date>.bak) is left: delete it when you like.'
}

function Undo-Block([string]$RecordedCfg) {
    if (-not (Test-BlockRuleThere)) { return }
    if ((Get-RetroArchProcesses).Count -gt 0) {
        Say '  RetroArch is open, so the setup can''t tell whether its network commands are on: the firewall rules that block their port stay. Close RetroArch and run this again.'
        return
    }
    $on = Find-CfgsWithPortOn $RecordedCfg
    if ($on.Count -gt 0) {
        foreach ($c in $on) { Say "  RetroArch's network commands are on in $c, so the firewall rules that block their port stay." }
        Say '  Turn them off (in RetroArch: Settings > Network > Network Commands), close RetroArch, and run this again.'
        return
    }
    Say '  No retroarch.cfg the setup knows of has RetroArch''s network commands on. If you gave an earlier setup a retroarch.cfg of your own (-RetroArchCfg), check its network commands are off before you say yes.'
    if (-not (Approve 'Remove the firewall rules that blocked RetroArch''s command port?' 'Windows Firewall' 'remove GameSlate''s RetroArch rules')) { return }
    Start-Elevated 'RemoveBlock'
    Say '  Done.'
}

if ($FunctionsOnly) { return }

# ---- the firewall, as administrator ----

function Invoke-ElevatedStep([string]$Step) {
    switch ($Step) {
        'RemoveBlock' {
            Remove-NetFirewallRule -Name $BlockPortRule, $BlockProgramRule -ErrorAction SilentlyContinue
        }
        'RemovePhone' {
            Remove-NetFirewallRule -Name $PhoneAllowRule, $PhoneBlockRule -ErrorAction SilentlyContinue
        }
    }
}

if ($Elevated) {
    Invoke-ElevatedStep $Elevated
    return
}

# Runs one firewall step as administrator: Windows asks. Only the step's name goes to it, as its
# own argument.
function Start-Elevated([string]$Step) {
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Elevated', $Step)
    $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $arguments -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "The firewall step '$Step' didn't finish (exit $($p.ExitCode))." }
}

# ---- asking ----

# A yes from the player for one change; under -WhatIf, says what would happen and says no.
function Approve([string]$Question, [string]$Target, [string]$Action) {
    if ($WhatIfPreference) {
        [void]$PSCmdlet.ShouldProcess($Target, $Action)
        return $false
    }
    Write-Host ''
    $answer = Read-Host "$Question [y/N]"
    return ($answer -match '^\s*(y|yes)\s*$')
}

function Say([string]$Text) { Write-Host $Text }

function Get-RetroArchProcesses { @(Get-Process -Name retroarch -ErrorAction SilentlyContinue) }

function Test-BlockRuleThere {
    return $null -ne (Get-NetFirewallRule -Name $BlockPortRule -ErrorAction SilentlyContinue)
}

# ---- undo ----

function Undo-Phone {
    if ($null -eq (Get-NetFirewallRule -Name $PhoneAllowRule, $PhoneBlockRule -ErrorAction SilentlyContinue)) { return }
    if (-not (Approve 'Remove the firewall rules for your phone''s access to GameSlate?' 'Windows Firewall' 'remove GameSlate''s phone rules')) { return }
    Start-Elevated 'RemovePhone'
    Say '  Done.'
}

# The disc an earlier setup named, under the setting's old name or its new one (DISC-04).
function Undo-Disc {
    foreach ($name in @('GAMESLATE_NETCMD_DISC', 'GAMESLATE_DISC')) {
        if ($null -eq [Environment]::GetEnvironmentVariable($name, 'User')) { continue }
        if (-not (Approve "Forget the disc GameSlate reads ($name)?" $name 'clear for your account')) { continue }
        [Environment]::SetEnvironmentVariable($name, $null, 'User')
        Say '  Done.'
    }
}

if ($Undo) {
    Undo-EarlierRetroArch
    Undo-Phone
    Undo-Disc
} else {
    Step-EarlierRetroArch
    Say ''
    Say 'GameSlate needs no other setup: start it with GameSlate.cmd. To let your phone connect, turn on Settings > Share with another device > Let other devices on this network connect, on this laptop.'
}
# Run from Explorer ("Run with PowerShell"), the window would close before it could be read.
if (-not $WhatIfPreference) { Read-Host 'Press Enter to close' | Out-Null }
