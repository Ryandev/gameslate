import { z } from 'zod';

/*
 * Pairing (docs/specs/pairing.md): which devices may change what the PC runs or reads. The PC's
 * own page is the primary; it adds devices with a one-time code, lists them, removes them.
 */

const PairedDeviceSchema = z
    .object({
        id: z.string(),
        /** the core's summary of the device's browser ("iPad · Safari") */
        name: z.string(),
        /** wall-clock ms */
        lastSeen: z.number(),
        /** whether it has a connection open now */
        connected: z.boolean(),
    })
    .strict();
export type PairedDeviceView = z.infer<typeof PairedDeviceSchema>;

const PendingCodeSchema = z.object({ id: z.string(), expiresInS: z.number() }).strict();

/** GET /api/pairing: who is asking, and on the PC's own page, its devices and pending codes
 * (never the codes). */
export const PairingViewSchema = z.discriminatedUnion('asker', [
    z
        .object({
            asker: z.literal('pc'),
            devices: z.array(PairedDeviceSchema),
            pending: z.array(PendingCodeSchema),
        })
        .strict(),
    z.object({ asker: z.literal('paired'), name: z.string() }).strict(),
    z.object({ asker: z.literal('unpaired') }).strict(),
]);
export type PairingView = z.infer<typeof PairingViewSchema>;

/** POST /api/pairing/add's answer: the https link with the code in its fragment, for the QR
 * code, and the landing link to open first. */
export const PairingCodeSchema = z
    .object({
        id: z.string(),
        link: z.string(),
        landingLink: z.string(),
        expiresInS: z.number(),
    })
    .strict();
export type PairingCode = z.infer<typeof PairingCodeSchema>;

/** POST /api/pairing/cancel and /remove */
export const PairingIdBodySchema = z.object({ id: z.string().max(64) }).strict();
/** POST /api/pairing/pair */
export const PairingSpendBodySchema = z.object({ code: z.string().max(64) }).strict();

/** What the connection protects and what it doesn't, said under every link to GameSlate: in
 * Share, under its QR code, and in the PC's start-up lines and `gameslate status` (PAIRING-21). */
export const SECURITY_NOTICE =
    "The connection is encrypted. On a device that installed GameSlate's certificate, your browser checks it's really your PC. On one that went past the warning instead, it can't: that keeps out other people on your Wi-Fi who are only looking, not someone set on getting in. Install the certificate only from your own Wi-Fi, and only on your own devices: a device that trusts it would trust any site the PC signs for. Any device on your Wi-Fi can see what GameSlate shows and change pins and notes; only devices you pair can install plugins or build maps. If your browser warns about the certificate again when you didn't change anything, don't continue. Your AI key is never sent to the PC.";
