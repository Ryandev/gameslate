import { authorityText } from '@gameslate/sdk';
import { askRunningCopy, type PairingCliIo } from '../pairing/cli.js';

/** The terminal and loopback, as `gameslate pairing` takes them. */
export type CertificateCliIo = PairingCliIo;
import {
    CERTIFICATE_RESET_PATH,
    CertificateResetSchema,
    type CertificateReset,
} from '../tls/certificate-reset.js';

/*
 * `gameslate certificate reset` on the PC (docs/specs/pairing.md, PAIRING-35): asks the
 * GameSlate running on this computer, through loopback, to make a new GameSlate's certificate,
 * and says what each device must do about it.
 */

export const CERTIFICATE_USAGE = `Usage: gameslate certificate reset [--yes]
  certificate reset make a new GameSlate's certificate and delete the old one's key (asks first
                    unless --yes); every device then installs the new one`;

const QUESTION =
    "Make a new GameSlate's certificate? Every device will warn about GameSlate until it installs the new one. [y/N] ";

/** Runs `gameslate certificate …`; the exit code. */
export async function runCertificate(
    args: readonly string[],
    port: number,
    io: CertificateCliIo,
): Promise<number> {
    const [sub, ...rest] = args;
    if (sub === 'reset' && rest.every(a => a === '--yes')) return reset(port, rest.length > 0, io);
    io.say(CERTIFICATE_USAGE);
    return 2;
}

async function reset(port: number, yes: boolean, io: CertificateCliIo): Promise<number> {
    if (!yes && !/^y(es)?$/i.test((await io.ask(QUESTION)).trim())) {
        io.say('Nothing changed.');
        return 1;
    }
    let answer: unknown;
    try {
        answer = await askRunningCopy(port, CERTIFICATE_RESET_PATH, io.fetch, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        });
    } catch (e) {
        /* Recovered: the failure is shown to the person running the command and the command
         * exits non-zero (1) */
        io.say(e instanceof Error ? e.message : String(e));
        return 1;
    }
    const read = CertificateResetSchema.safeParse(answer);
    if (!read.success) {
        /* another version's answer: the reset may well have happened */
        io.say(
            `GameSlate answered on port ${port}, but not in a form this version reads: it may have made a new certificate. \`gameslate status\` shows the one in use.`,
        );
        return 1;
    }
    for (const line of resetLines(read.data)) io.say(line);
    return 0;
}

/** What the command prints after a reset (PAIRING-35): the new certificate, and what every
 * device must do. */
export function resetLines({ made, replaced, landing }: CertificateReset): string[] {
    const install =
        landing === null
            ? ' from GameSlate’s link (Settings → Share with another device, on this PC)'
            : `: open ${landing} on it and follow the steps`;
    const installLine = `Every phone, tablet and computer will warn about GameSlate until it installs the new certificate${install}.`;
    const fingerprintLine = `  ${authorityText(made)}`;
    if (replaced.kind === 'none')
        return [
            `Made GameSlate's certificate, "${made.name}". There was none before, so no device has an old one to remove.`,
            fingerprintLine,
            installLine,
        ];
    const old = replaced.kind === 'named' ? `"${replaced.name}"` : 'the old GameSlate certificate';
    return [
        `Made a new GameSlate's certificate, "${made.name}", and deleted the old one's key from GameSlate's settings folder.`,
        ...(replaced.kind === 'unreadable'
            ? [`  The old certificate's file couldn't be read: ${replaced.why}`]
            : []),
        fingerprintLine,
        installLine,
        `Then remove ${old} from each device: until it's removed, that device trusts anything signed with the old key.`,
        `  iPhone and iPad: Settings → General → VPN & Device Management, tap ${old}, then Remove Profile.`,
        `  Android, Windows and macOS: remove ${old} from the certificates you trusted it in.`,
        ...(replaced.kind === 'named' && replaced.name === made.name
            ? [
                  '  The new certificate has the same name: remove the one whose SHA-256 differs from the one above.',
              ]
            : []),
    ];
}
