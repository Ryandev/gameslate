import { execFile } from 'node:child_process';
import { isHomeAddress, isLocalDnsName } from './certificate.js';
import type { ServerIdentity } from './certificate-store.js';
import { guard } from '@gameslate/sdk';

/*
 * The one https name a system has (docs/specs/pairing.md, "One https name per system"): the
 * `.local` name avahi actually publishes on Linux (`chimeraos.local`, or `chimeraos-2.local`
 * after another PC took the name first), else GameSlate's own mDNS name (`gameslate-<pc>.local`,
 * NETWORK-07), which is what Windows and macOS have, and a Linux without avahi.
 */

const AVAHI_TIMEOUT_MS = 5000;

/** Runs a command and gives its output, or throws (a test's stand-in answers as avahi would). */
export type RunCommand = (file: string, args: readonly string[]) => Promise<string>;

export const runCommand: RunCommand = (file, args) =>
    new Promise((resolve, reject) => {
        execFile(file, [...args], { timeout: AVAHI_TIMEOUT_MS }, (error, stdout, stderr) => {
            if (error === null) resolve(stdout);
            else reject(new Error(`${file} failed: ${error.message} ${stderr}`.trim()));
        });
    });

/* What busctl says when there is no avahi to ask: no busctl at all (Windows, macOS), or no
 * avahi on the system bus, or avahi installed and not enabled. The two system buses word it
 * differently: dbus-daemon (Ubuntu) and dbus-broker (Arch, Fedora). Anything else (a timeout, a
 * bus that is down) is a failure: the minute's check then keeps the name and certificate it has
 * (https-service.ts). */
const NO_AVAHI =
    /ENOENT|ServiceUnknown|was not provided by any \.service files|name is not activatable|activation request failed: unknown unit|Unit dbus-org\.freedesktop\.Avahi\.service not found/i;

/** The name avahi publishes for this PC, asked over D-Bus, or null where there is no avahi to
 * ask (another system, or avahi not installed or running): then GameSlate's own name is the
 * https name. Throws when avahi couldn't be asked. */
export async function findAvahiName(run: RunCommand): Promise<string | null> {
    let out: string;
    try {
        out = await run('busctl', [
            '--system',
            'call',
            'org.freedesktop.Avahi',
            '/',
            'org.freedesktop.Avahi.Server',
            'GetHostNameFqdn',
        ]);
    } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        if (NO_AVAHI.test(why)) return null;
        throw new Error(`couldn't ask avahi for this PC's name: ${why}`);
    }
    const name = /^s "([^"]+)"\s*$/.exec(out)?.[1]?.toLowerCase();
    guard(
        name !== undefined && isLocalDnsName(name),
        `avahi gave a name a certificate can't hold: ${out.trim()}`,
    );
    return name;
}

/** `find`, except that once avahi has given a name, its absence later (avahi restarting) is a
 * failure, not "no avahi": the minute's check then keeps the name and certificate in use,
 * rather than move every device to GameSlate's own name and back. */
export function keptAvahiName(find: () => Promise<string | null>): () => Promise<string | null> {
    let seen = false;
    return async () => {
        const name = await find();
        if (name !== null) seen = true;
        else guard(!seen, 'avahi gave this PC a name before, and is gone now');
        return name;
    };
}

/** What the server certificate holds (PAIRING-01): the https name first, GameSlate's own mDNS
 * name, and the PC's address when it is a home network's (a public one can't go in a
 * certificate every trusting device accepts, and https by name still works without it). */
export function serverIdentity(
    httpsName: string,
    mdnsFqdn: string,
    ip: string | null,
): ServerIdentity {
    return {
        dnsNames: [...new Set([httpsName, mdnsFqdn])],
        ipAddresses: ip !== null && isHomeAddress(ip) ? [ip] : [],
    };
}
