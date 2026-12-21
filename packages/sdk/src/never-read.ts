/*
 * The programs no plugin ever reads (docs/specs/settings.md, SETTINGS-104..106): browsers,
 * password managers and keyrings, key agents, Steam's own client, chat apps and GameSlate itself.
 * They are the core's own fixed list: it is constants here, with no way to add to it, take from it
 * or turn it off at run time, and a plugin runs in a sandbox that has no door to it. A program is
 * judged by the name of its executable file (case ignored, a `.exe` ending dropped); that is the
 * core's judgement and no promise against a game that renames its own program: the boundary
 * against a hostile plugin stays the builds its manifest lists (SETTINGS-47).
 */

/** One program the list names: what the player reads, and the executable names that are it. */
export interface NeverReadProgram {
    label: string;
    /** lower case, no `.exe` ending: what `neverReadName` compares */
    names: readonly string[];
}

export interface NeverReadKind {
    id: 'browsers' | 'secrets' | 'steam' | 'chat' | 'mail' | 'gameslate';
    title: string;
    programs: readonly NeverReadProgram[];
}

export const NEVER_READ: readonly NeverReadKind[] = [
    {
        id: 'browsers',
        title: 'Browsers',
        programs: [
            { label: 'Firefox', names: ['firefox', 'firefox-bin', 'firefox-esr', 'firefox.real'] },
            { label: 'Chrome', names: ['chrome', 'google-chrome', 'google-chrome-stable'] },
            { label: 'Chromium', names: ['chromium', 'chromium-browser'] },
            { label: 'Edge', names: ['msedge', 'microsoft-edge', 'microsoft-edge-stable'] },
            { label: 'Brave', names: ['brave', 'brave-browser'] },
            { label: 'Opera', names: ['opera'] },
            { label: 'Vivaldi', names: ['vivaldi', 'vivaldi-bin'] },
            { label: 'Safari', names: ['safari'] },
            { label: 'LibreWolf', names: ['librewolf'] },
            { label: 'Waterfox', names: ['waterfox'] },
            { label: 'Floorp', names: ['floorp'] },
        ],
    },
    {
        id: 'secrets',
        title: 'Password managers, keyrings and key agents',
        programs: [
            /* KeePass under mono runs as `mono`: a name check can't catch it */
            { label: 'KeePass', names: ['keepass'] },
            { label: 'KeePassXC', names: ['keepassxc'] },
            { label: 'Bitwarden', names: ['bitwarden'] },
            { label: '1Password', names: ['1password'] },
            { label: 'gnome-keyring-daemon', names: ['gnome-keyring-daemon'] },
            { label: 'kwalletd', names: ['kwalletd', 'kwalletd5', 'kwalletd6'] },
            { label: 'ssh-agent', names: ['ssh-agent'] },
            { label: 'gpg-agent', names: ['gpg-agent'] },
            { label: 'gcr-ssh-agent', names: ['gcr-ssh-agent'] },
        ],
    },
    {
        id: 'steam',
        title: "Steam's client",
        programs: [
            { label: 'steam', names: ['steam'] },
            { label: 'steamwebhelper', names: ['steamwebhelper'] },
            { label: 'steam.exe', names: ['steam'] },
            { label: 'steamservice.exe', names: ['steamservice'] },
        ],
    },
    {
        id: 'chat',
        title: 'Chat apps',
        programs: [
            { label: 'Discord', names: ['discord', 'discordcanary', 'discordptb'] },
            { label: 'Vesktop', names: ['vesktop'] },
            { label: 'Slack', names: ['slack'] },
            { label: 'Telegram', names: ['telegram', 'telegram-desktop'] },
            { label: 'Signal', names: ['signal', 'signal-desktop'] },
            { label: 'Element', names: ['element', 'element-desktop'] },
            { label: 'Teams', names: ['teams', 'ms-teams', 'teams-for-linux'] },
            { label: 'Zoom', names: ['zoom', 'zoom.us'] },
        ],
    },
    {
        id: 'mail',
        title: 'Mail',
        programs: [{ label: 'Thunderbird', names: ['thunderbird'] }],
    },
    {
        id: 'gameslate',
        title: 'GameSlate itself',
        programs: [{ label: 'GameSlate', names: ['gameslate'] }],
    },
];

const NAMES: ReadonlySet<string> = new Set(
    NEVER_READ.flatMap(kind => kind.programs.flatMap(p => p.names)),
);

/** A program's name as the list compares it: the file's name (a path is cut to it), lower case,
 * a `.exe` ending dropped. */
export function neverReadName(program: string): string {
    const base = program.split(/[/\\]/).pop() ?? program;
    /* Linux names a running program whose file was replaced `firefox (deleted)` */
    return base
        .replace(/ \(deleted\)$/, '')
        .toLowerCase()
        .replace(/\.exe$/, '');
}

/** Whether `program` (an executable's name or path) is one no plugin ever reads. */
export function isNeverRead(program: string): boolean {
    return NAMES.has(neverReadName(program));
}
