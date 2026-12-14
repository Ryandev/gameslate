import { describe, expect, it } from 'vitest';
import { isIpLiteral, localNameProblem } from './host-names.js';

describe('isIpLiteral', () => {
    it.each([
        '127.0.0.1',
        '8.8.8.8',
        '1.2.3',
        '2130706433',
        '0x7f',
        'a.0x7f',
        'a.0x',
        '[::1]',
        '::1',
        '1.2.3.4.',
        '1.2.3.4..',
    ])('SETTINGS-53: %s is an IP address', host => expect(isIpLiteral(host)).toBe(true));

    it.each(['github.com', 'example.com.', '1.example.com', 'x0.org', 'a.0xg'])(
        'SETTINGS-53: %s is a name',
        host => expect(isIpLiteral(host)).toBe(false),
    );
});

describe('localNameProblem', () => {
    it.each([
        ['localhost', /this machine/],
        ['LOCALHOST', /this machine/],
        ['app.localhost', /this machine/],
        ['intranet', /local network name/],
        ['nas.local', /local network name/],
        ['nas.local.', /local network name/],
        ['nas.lan', /local network name/],
        ['printer.home.arpa', /local network name/],
        ['build.internal', /local network name/],
        /* review 2026-12-14: every trailing dot, empty labels, the bare suffix */
        ['localhost.', /this machine/],
        ['localhost..', /this machine/],
        ['x.local..', /local network name/],
        ['nas.', /local network name/],
        ['home.arpa', /local network name/],
        ['home.arpa.', /local network name/],
        ['a..example.com', /empty label/],
        ['.example.com', /empty label/],
    ])('SETTINGS-53: refuses %s', (host, why) => {
        expect(localNameProblem(host)).toMatch(why);
    });

    it.each(['github.com', 'freedoom.github.io', 'example.com.', 'mylocal.com', 'lan.example.org'])(
        'SETTINGS-53: takes %s',
        host => expect(localNameProblem(host)).toBeNull(),
    );
});
