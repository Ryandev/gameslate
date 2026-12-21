import { describe, expect, it } from 'vitest';
import { isNeverRead, NEVER_READ, neverReadName } from './never-read.js';

describe('the never-readable programs', () => {
    /* SETTINGS-104: every name in the spec, one row per kind */
    it.each([
        [
            'browsers',
            [
                'firefox',
                'chrome',
                'chromium',
                'msedge',
                'brave',
                'opera',
                'vivaldi',
                'safari',
                'firefox-esr',
                'firefox.real',
                'librewolf',
                'waterfox',
                'floorp',
            ],
        ],
        [
            'secrets',
            [
                'keepass',
                'keepassxc',
                'bitwarden',
                '1password',
                'gnome-keyring-daemon',
                'kwalletd',
                'ssh-agent',
                'gpg-agent',
                'gcr-ssh-agent',
            ],
        ],
        ['steam', ['steam', 'steamwebhelper', 'steam.exe', 'steamservice.exe']],
        [
            'chat',
            [
                'discord',
                'discordcanary',
                'discordptb',
                'vesktop',
                'slack',
                'telegram',
                'signal',
                'element',
                'teams',
                'zoom',
            ],
        ],
        ['mail', ['thunderbird']],
        ['gameslate', ['gameslate']],
    ])('SETTINGS-104: %s are refused: %j', (id, names) => {
        expect(NEVER_READ.map(k => k.id)).toContain(id);
        for (const name of names) expect(isNeverRead(name), name).toBe(true);
    });

    it('SETTINGS-104: ignores case and a .exe ending, and judges the executable file by its name', () => {
        expect(isNeverRead('FireFox')).toBe(true);
        expect(isNeverRead('Discord.EXE')).toBe(true);
        expect(isNeverRead('/home/user/.steam/steam/ubuntu12_32/steam')).toBe(true);
        expect(isNeverRead('C:\\Program Files\\Slack\\slack.exe')).toBe(true);
        expect(neverReadName('/x/Steam.exe')).toBe('steam');
    });

    it('SETTINGS-104: a program whose file was replaced while it ran is still refused', () => {
        expect(isNeverRead('firefox (deleted)')).toBe(true);
        expect(isNeverRead('/usr/lib/firefox/Firefox (deleted)')).toBe(true);
        expect(neverReadName('steam.exe (deleted)')).toBe('steam');
    });

    it('SETTINGS-104: a game or a near name is not on the list', () => {
        for (const name of [
            'game.exe',
            'steamer',
            'firefoxy',
            'dsda-doom',
            'gameslate-plugin',
            '/steam/game',
        ])
            expect(isNeverRead(name), name).toBe(false);
    });

    it('SETTINGS-106: every kind has a title, and every program a label and names', () => {
        for (const kind of NEVER_READ) {
            expect(kind.title).not.toBe('');
            for (const p of kind.programs) {
                expect(p.label).not.toBe('');
                expect(p.names.length).toBeGreaterThan(0);
            }
        }
        expect(NEVER_READ.map(k => k.title)).toEqual([
            'Browsers',
            'Password managers, keyrings and key agents',
            "Steam's client",
            'Chat apps',
            'Mail',
            'GameSlate itself',
        ]);
    });
});
