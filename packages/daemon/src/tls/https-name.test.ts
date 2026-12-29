import { describe, expect, it } from 'vitest';
import { findAvahiName, keptAvahiName, serverIdentity } from './https-name.js';

describe('the https name', () => {
    it('PAIRING-02: is the name avahi publishes, read over D-Bus, a rename included', async () => {
        const asked: Array<readonly string[]> = [];
        const name = await findAvahiName((file, args) => {
            asked.push([file, ...args]);
            return Promise.resolve('s "ChimeraOS-2.local"\n');
        });
        expect(name).toBe('chimeraos-2.local');
        expect(asked[0]).toEqual([
            'busctl',
            '--system',
            'call',
            'org.freedesktop.Avahi',
            '/',
            'org.freedesktop.Avahi.Server',
            'GetHostNameFqdn',
        ]);
    });

    it.each([
        ['no busctl', 'busctl failed: spawn busctl ENOENT'],
        [
            'no avahi on the bus',
            'busctl failed: Command failed: busctl Call failed: The name org.freedesktop.Avahi was not provided by any .service files',
        ],
        ['avahi not running', 'busctl failed: org.freedesktop.DBus.Error.ServiceUnknown'],
        [
            'no avahi, dbus-broker (Arch)',
            'busctl failed: Command failed: busctl Call failed: The name is not activatable',
        ],
        [
            'avahi installed and not enabled, dbus-broker',
            "busctl failed: Command failed: busctl Call failed: Could not activate remote peer 'org.freedesktop.Avahi': activation request failed: unknown unit",
        ],
        [
            'avahi installed and not enabled, dbus-daemon',
            'busctl failed: Command failed: busctl Call failed: Unit dbus-org.freedesktop.Avahi.service not found.',
        ],
    ])(
        'PAIRING-01: is none from avahi where there is no avahi to ask (%s): then GameSlate names itself',
        async (_, said) => {
            expect(await findAvahiName(() => Promise.reject(new Error(said)))).toBeNull();
        },
    );

    it('PAIRING-02: a check that times out throws, so the name and certificate in use stay', async () => {
        await expect(
            findAvahiName(() =>
                Promise.reject(new Error('busctl failed: Command failed (killed: SIGTERM)')),
            ),
        ).rejects.toThrow(/couldn't ask avahi/);
    });

    it.each([['s "evil.example"'], ['s ""'], ['nonsense']])(
        'PAIRING-02: refuses %j from avahi rather than put it in a certificate',
        async out => {
            await expect(findAvahiName(() => Promise.resolve(out))).rejects.toThrow(
                /a name a certificate can't hold/,
            );
        },
    );
});

describe('the https name, kept', () => {
    it("PAIRING-05: avahi gone after it gave a name is a failure, so the one name doesn't change", async () => {
        const answers: Array<string | null> = [null, 'chimeraos.local', null];
        const kept = keptAvahiName(() => Promise.resolve(answers.shift() ?? null));
        expect(await kept()).toBeNull();
        expect(await kept()).toBe('chimeraos.local');
        await expect(kept()).rejects.toThrow(/is gone now/);
    });
});

describe('what the server certificate holds', () => {
    it("PAIRING-01: the https name first, GameSlate's own name and the home address", () => {
        expect(
            serverIdentity('chimeraos.local', 'gameslate-chimeraos.local', '192.168.1.250'),
        ).toEqual({
            dnsNames: ['chimeraos.local', 'gameslate-chimeraos.local'],
            ipAddresses: ['192.168.1.250'],
        });
    });

    it("PAIRING-01: one name once, where the https name is GameSlate's own", () => {
        expect(serverIdentity('gameslate-pc.local', 'gameslate-pc.local', null)).toEqual({
            dnsNames: ['gameslate-pc.local'],
            ipAddresses: [],
        });
    });

    it('PAIRING-01: no address a certificate may not hold (a public one)', () => {
        expect(serverIdentity('pc.local', 'gameslate-pc.local', '203.0.113.9').ipAddresses).toEqual(
            [],
        );
    });
});
