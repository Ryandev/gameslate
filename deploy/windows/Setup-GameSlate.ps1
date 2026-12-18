<#
.SYNOPSIS
    GameSlate's setup on a Windows laptop: the firewall for your phone, and the disc. It asks
    before each change and changes nothing you say no to.

.DESCRIPTION
    docs/specs/windows.md, WINDOWS-14, 17..19, 25. In order:
      0. Only when an earlier setup turned on RetroArch's network commands: put retroarch.cfg's
         three settings back and remove the firewall rules that blocked RetroArch's command port.
         GameSlate reads RetroArch's memory directly now and uses neither.
      1. Firewall: let your phone reach GameSlate (TCP 4310) on private networks only.
      2. The disc: which Castlevania: Symphony of the Night disc GameSlate reads.
    -Undo reverses each, with a yes for each. -WhatIf says what it would do and changes nothing.
    Only the firewall commands run as administrator: Windows asks for each.

.EXAMPLE
    Setup-GameSlate.cmd
    Setup-GameSlate.cmd -Undo
    (the .cmd runs this script with -ExecutionPolicy Bypass: it isn't signed, WINDOWS-21)
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [switch]$Undo,
    # the disc, instead of choosing it in a window
    [string]$Disc,
    # internal: the one firewall step this run makes, as administrator
    [ValidateSet('', 'RemoveBlock', 'AddPhone', 'RemovePhone')]
    [string]$Elevated = '',
    # for tests: define the functions and stop
    [switch]$FunctionsOnly
)

$ErrorActionPreference = 'Stop'

$GameSlatePort = 4310
$Group = 'GameSlate'
# an earlier setup's rules, which blocked RetroArch's command port (WINDOWS-25)
$BlockPortRule = 'GameSlate-RetroArch-Port-Block'
$BlockProgramRule = 'GameSlate-RetroArch-Program-Block'
$PhoneAllowRule = 'GameSlate-Phone-Allow'
$PhoneBlockRule = 'GameSlate-Phone-Block-Public'
# the retroarch.cfg settings an earlier setup turned on, put back by WINDOWS-25
$CfgKeys = @('network_cmd_enable', 'network_cmd_port', 'network_cmd_bind_address')
$NodeExe = Join-Path $PSScriptRoot 'app\node\node.exe'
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

# Whether an inbound rule's filters reach a program (by its path, wildcards allowed).
function Test-RuleReaches([string]$Program, [string]$Package, [string]$ProgramLike) {
    # a Store app's rule (a package, or an owner: Windows' own app rules) lets only that app in
    if ($Package -and $Package -ne 'Any' -and $Package -ne '*') { return $false }
    return [bool]($Program -and $Program -ne 'Any' -and ($Program -like $ProgramLike))
}

# What to tell the player about each Public network they're on: their phone can't reach
# GameSlate there (the phone rule is for Private networks), and how to make it Private. Nothing
# here changes it.
function Get-PublicNetworkNotes($Profiles) {
    $notes = @()
    foreach ($n in @($Profiles | Where-Object { "$($_.NetworkCategory)" -eq 'Public' })) {
        $kind = 'Wi-Fi'
        if ("$($n.InterfaceAlias)" -notmatch 'Wi-?Fi|WLAN|Wireless') { $kind = 'Ethernet' }
        $notes += "  Your network '$($n.Name)' is set to Public, so your phone can't reach GameSlate on it."
        $notes += "  If it's your home network, make it Private: Settings > Network & internet > $kind > '$($n.Name)' > Network profile type: Private. This setup doesn't change it for you."
    }
    return , $notes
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
        'AddPhone' {
            Remove-NetFirewallRule -Name $PhoneAllowRule, $PhoneBlockRule -ErrorAction SilentlyContinue
            New-NetFirewallRule -Name $PhoneAllowRule -Group $Group -DisplayName 'GameSlate: phone access (private networks)' `
                -Direction Inbound -Protocol TCP -LocalPort $GameSlatePort -Program $NodeExe `
                -RemoteAddress LocalSubnet -Action Allow -Profile Private | Out-Null
            New-NetFirewallRule -Name $PhoneBlockRule -Group $Group -DisplayName 'GameSlate: no access on public networks' `
                -Direction Inbound -Program $NodeExe -Action Block -Profile Public, Domain | Out-Null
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

# Enabled inbound rules (not GameSlate's) whose filters reach a program.
function Get-RulesReaching([string]$Action, [string]$ProgramLike) {
    $rules = @(Get-NetFirewallRule -Direction Inbound -Action $Action -Enabled True -ErrorAction SilentlyContinue |
        Where-Object { $_.Group -ne $Group })
    if ($rules.Count -eq 0) { return , @() }
    $apps = @{}
    foreach ($f in (Get-NetFirewallApplicationFilter -All)) { $apps[$f.InstanceID] = $f }
    $found = @($rules | Where-Object {
            $af = $apps[$_.Name]
            $null -ne $af -and (Test-RuleReaches $af.Program "$($af.Package)$($_.Owner)" $ProgramLike)
        })
    return , $found
}

# ---- the steps ----

function Step-Phone {
    Say 'Step 1 of 2: let your phone reach GameSlate on this laptop, on private (home) networks only.'
    foreach ($r in (Get-RulesReaching 'Allow' $NodeExe)) { Say "  An earlier rule lets this GameSlate in: '$($r.DisplayName)'." }
    foreach ($r in (Get-RulesReaching 'Block' $NodeExe)) { Say "  An earlier rule blocks this GameSlate: '$($r.DisplayName)' (Windows makes one when its own question is answered Cancel). Remove it in 'Windows Defender Firewall with Advanced Security' if your phone can't connect." }
    $profiles = @()
    try { $profiles = @(Get-NetConnectionProfile -ErrorAction Stop) } catch { $profiles = @() }
    if ($profiles.Count -eq 0) {
        Say "  Windows didn't say which network this laptop is on, so the setup can't tell whether it's Public. If your phone can't connect, check Settings > Network & internet > Wi-Fi (or Ethernet) > your network > Network profile type: Private."
    }
    foreach ($line in (Get-PublicNetworkNotes $profiles)) { Say $line }
    if (-not (Approve "Allow devices on your home network to reach GameSlate (TCP $GameSlatePort), and keep public networks out?" 'Windows Firewall' "allow inbound TCP $GameSlatePort for $NodeExe on Private")) { return }
    Start-Elevated 'AddPhone'
    Say '  Done.'
}

function Step-Disc {
    Say ''
    Say 'Step 2 of 2: the Castlevania: Symphony of the Night disc GameSlate reads (your own dump, .cue or .bin).'
    if (-not (Approve 'Choose the disc now?' 'GAMESLATE_NETCMD_DISC' 'set for your account')) { return }
    $path = $Disc
    if (-not $path) {
        Add-Type -AssemblyName System.Windows.Forms
        $dialog = New-Object System.Windows.Forms.OpenFileDialog
        $dialog.Filter = 'Disc image (*.cue;*.bin)|*.cue;*.bin'
        $dialog.Title = 'Your Castlevania: Symphony of the Night disc'
        if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { Say '  No disc chosen.'; return }
        $path = $dialog.FileName
    }
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { Say "  There's no file at $path."; return }
    [Environment]::SetEnvironmentVariable('GAMESLATE_NETCMD_DISC', $path, 'User')
    Say '  Done.'
}

# ---- undo ----

function Undo-Phone {
    if ($null -eq (Get-NetFirewallRule -Name $PhoneAllowRule, $PhoneBlockRule -ErrorAction SilentlyContinue)) { return }
    if (-not (Approve 'Remove the firewall rules for your phone''s access to GameSlate?' 'Windows Firewall' 'remove GameSlate''s phone rules')) { return }
    Start-Elevated 'RemovePhone'
    Say '  Done.'
}

function Undo-Disc {
    if ($null -eq [Environment]::GetEnvironmentVariable('GAMESLATE_NETCMD_DISC', 'User')) { return }
    if (-not (Approve 'Forget the disc GameSlate reads?' 'GAMESLATE_NETCMD_DISC' 'clear for your account')) { return }
    [Environment]::SetEnvironmentVariable('GAMESLATE_NETCMD_DISC', $null, 'User')
    Say '  Done.'
}

if ($Undo) {
    Undo-EarlierRetroArch
    Undo-Phone
    Undo-Disc
} else {
    Step-EarlierRetroArch
    Step-Phone
    Step-Disc
    Say ''
    Say 'Setup is over. Start GameSlate with GameSlate.cmd.'
}
# Run from Explorer ("Run with PowerShell"), the window would close before it could be read.
if (-not $WhatIfPreference) { Read-Host 'Press Enter to close' | Out-Null }
