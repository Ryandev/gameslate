import { z } from 'zod';

/*
 * Settings → Share with another device's switch, "Let other devices on this network connect"
 * (docs/specs/network-access.md). Off, Mabel answers only the computer it runs on.
 */

const SwitchShape = {
    /** set by how Mabel was started (the gaming PC's service): the switch can't change it */
    fixed: z.boolean(),
    /** the PC's system, for the one note that differs: Windows' firewall asks about Node */
    pcOs: z.enum(['windows', 'other']),
    /** whether the core lists any Windows game it can read (WINGAME-12): the no-game page says
     * "start a game" for Windows only when one can be found running (SHELL-58); absent, none */
    windowsGames: z.boolean().optional(),
    /** whether the asking connection is the PC's own (its socket's address is loopback):
     * only there can the switch be turned on, and only there does Share need the PC's
     * network link in place of the page's own address */
    here: z.boolean(),
    /** an address Mabel should listen on and couldn't (its words), else null */
    problem: z.string().nullable(),
};

/** Mabel's certificate as a device shows it in the installed certificate's details
 * (PAIRING-20): an optional check, given only to the PC's own page. */
export const AuthorityCheckSchema = z
    .object({
        /** SHA-256 of the certificate, in groups of four hex digits */
        fingerprint: z.string().regex(/^([0-9A-F]{4} ){15}[0-9A-F]{4}$/),
        /** the day it ends, `YYYY-MM-DD` (UTC) */
        validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        /** it ends before a new server certificate would, so the secure address stops working
         * on `validUntil` unless the player makes a new one (PAIRING-35) */
        endsEarly: z.boolean(),
    })
    .strict();
export type AuthorityCheck = z.infer<typeof AuthorityCheckSchema>;

/** Mabel's certificate in words, the same in the PC's start-up lines and
 * `mabel status` (PAIRING-20). */
export function authorityText(check: AuthorityCheck): string {
    return `Mabel's certificate: SHA-256 ${check.fingerprint}, valid until ${check.validUntil}`;
}

/** What to run when Mabel's certificate must be remade (PAIRING-35). `command` is Mabel's command as the
 * system the text is said on has it (`Os.mabelCommand`): Linux's folder isn't on the PATH and Windows has
 * no `mabel` at all (LINUXINSTALL-80). */
export function certificateResetAdvice(command: string): string {
    return `Make a new one with \`${command} certificate reset\` on this PC; every device then installs it again.`;
}

/** What `mabel status` and the start-up lines say when Mabel's certificate ends
 * before a new server certificate would (PAIRING-35), naming the command that remakes it. */
export function authorityEndingText(check: AuthorityCheck, command: string): string {
    return `Mabel's certificate ends on ${check.validUntil}, sooner than a new server certificate would: after that day no device can open the secure app. ${certificateResetAdvice(command)}`;
}

/** GET /api/network, and the answer to POST /api/network: whether other devices on the network
 * may connect (`lan`), and while they may, the address a phone opens (`link`: the PC's network
 * address or its .local name). */
export const NetworkAccessResponseSchema = z.discriminatedUnion('lan', [
    z
        .object({
            lan: z.literal(true),
            link: z.string(),
            /** the landing page by the PC's address, for a device that can't resolve `.local`
             * (PAIRING-36), or null when the PC has no home network address */
            addressLink: z.string().nullable(),
            /** the https app on the same name (PAIRING-20) */
            secureLink: z.string(),
            /** Mabel's certificate to compare, on the PC's own page; null to any other
             * device, where a page in the middle could rewrite it (PAIRING-20) */
            authority: AuthorityCheckSchema.nullable(),
            /** the minute check of the PC's name and address failed: the PC's words, the
             * reason left out (PAIRING-39), else null */
            checkProblem: z.string().nullable(),
            ...SwitchShape,
        })
        .strict(),
    z.object({ lan: z.literal(false), link: z.null(), ...SwitchShape }).strict(),
]);
export type NetworkAccessResponse = z.infer<typeof NetworkAccessResponseSchema>;

/** POST /api/network: on only from the PC itself; off from any device. */
export const NetworkAccessBodySchema = z.object({ lan: z.boolean() }).strict();
export type NetworkAccessBody = z.infer<typeof NetworkAccessBodySchema>;
