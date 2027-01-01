import type { AuthorityCheck } from './network-access-schema.js';

/** Mabel's certificate in words, the same in the PC's start-up lines and
 * `mabel status` (PAIRING-20). */
export function authorityText(check: AuthorityCheck): string {
    return `Mabel's certificate: SHA-256 ${check.fingerprint}, valid until ${check.validUntil}`;
}

/** What to run when Mabel's certificate must be remade (PAIRING-35). */
export const CERTIFICATE_RESET_ADVICE =
    'Make a new one with `mabel certificate reset` on this PC; every device then installs it again.';

/** What `mabel status` and the start-up lines say when Mabel's certificate ends
 * before a new server certificate would (PAIRING-35), naming the command that remakes it. */
export function authorityEndingText(check: AuthorityCheck): string {
    return `Mabel's certificate ends on ${check.validUntil}, sooner than a new server certificate would: after that day no device can open the secure app. ${CERTIFICATE_RESET_ADVICE}`;
}
