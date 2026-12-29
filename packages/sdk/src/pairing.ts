import { z } from 'zod';

/*
 * Pairing (docs/specs/pairing.md): which devices may change what the PC runs or reads. The
 * primary (the first device to load GameSlate, PAIRING-59, or the PC's own page) adds devices
 * with a one-time code, lists them, removes them.
 */

const PairedDeviceSchema = z
    .object({
        id: z.string(),
        /** the core's summary of the device's browser ("iPad · Safari") */
        name: z.string(),
        /** the name typed for it, when one was (PAIRING-139) */
        givenName: z.string().optional(),
        /** wall-clock ms */
        lastSeen: z.number(),
        /** whether it has a connection open now */
        connected: z.boolean(),
        /** whether it is the primary device (PAIRING-59, 64) */
        main: z.boolean(),
    })
    .strict();
export type PairedDeviceView = z.infer<typeof PairedDeviceSchema>;

const PendingCodeSchema = z
    .object({
        id: z.string(),
        expiresInS: z.number(),
        /** the typed half was used up by wrong tries; the link still works (PAIRING-77) */
        typedUsedUp: z.boolean().optional(),
    })
    .strict();

/** Whether GameSlate has a primary device, as the PC says it to the one that manages devices:
 * none yet, the PC's own page, or a device (PAIRING-59, 64). */
export const MainDeviceSchema = z.enum(['none', 'pc', 'device']);
export type MainDevice = z.infer<typeof MainDeviceSchema>;

/** GET /api/pairing: who is asking, and, for the PC's own page and the primary device, its devices
 * and pending codes (never the codes). The others learn only whether GameSlate has a primary
 * device: a page that finds it has none claims it (PAIRING-59). */
export const PairingViewSchema = z.discriminatedUnion('asker', [
    z
        .object({
            asker: z.literal('pc'),
            devices: z.array(PairedDeviceSchema),
            pending: z.array(PendingCodeSchema),
            main: MainDeviceSchema,
        })
        .strict(),
    z
        .object({
            asker: z.literal('primary'),
            name: z.string(),
            devices: z.array(PairedDeviceSchema),
            pending: z.array(PendingCodeSchema),
        })
        .strict(),
    z
        .object({
            asker: z.literal('paired'),
            name: z.string(),
            givenName: z.string().optional(),
            hasMain: z.boolean(),
        })
        .strict(),
    z.object({ asker: z.literal('unpaired'), hasMain: z.boolean() }).strict(),
]);
export type PairingView = z.infer<typeof PairingViewSchema>;

/** POST /api/pairing/main's answer (PAIRING-79, 111): the PC's view after the move, and who the
 * primary device was at the move as the PC saw it: its id and the name the list shows, or null when
 * there was none or it was the PC's own browser. Nothing else of the old device goes out. */
export const MakeMainAnswerSchema = z
    .object({
        view: PairingViewSchema,
        before: z.object({ id: z.string(), name: z.string() }).strict().nullable(),
    })
    .strict();
export type MakeMainAnswer = z.infer<typeof MakeMainAnswerSchema>;

/** POST /api/pairing/add's answer: the https link with the code in its fragment, for the QR
 * code, the landing link to open first, and the short code of eight digits shown "1234 5678"
 * to type on a page that has no address bar (PAIRING-75). */
export const PairingCodeSchema = z
    .object({
        id: z.string(),
        link: z.string(),
        shortCode: z.string().regex(/^\d{4} \d{4}$/),
        landingLink: z.string(),
        expiresInS: z.number(),
    })
    .strict();
export type PairingCode = z.infer<typeof PairingCodeSchema>;

/** POST /api/pairing/cancel and /remove */
export const PairingIdBodySchema = z.object({ id: z.string().max(64) }).strict();
/** POST /api/pairing/pair */
export const PairingSpendBodySchema = z
    .object({ code: z.string().max(64), touch: z.boolean().optional() })
    .strict();
/** POST /api/pairing/claim: the one word the device adds of itself, whether it has a touch screen
 * (an iPad's Safari reads as a Mac); the PC only picks between its own fixed labels with it
 * (PAIRING-120, 121). */
export const PairingClaimBodySchema = z.object({ touch: z.boolean().optional() }).strict();

/** What the connection protects and what it doesn't, said under every link to GameSlate: in
 * Share, under its QR code, and in the PC's start-up lines and `gameslate status` (PAIRING-21). */
export const SECURITY_NOTICE =
    "The connection is encrypted. On a device that installed GameSlate's certificate, your browser checks it's really your PC. On one that went past the warning instead, it can't: that keeps out other people on your Wi-Fi who are only looking, not someone set on getting in. Install the certificate only from your own Wi-Fi, and only on your own devices: a device that trusts it would trust any site the PC signs for. A device sees nothing of GameSlate until you pair it on the PC; only a paired device can open it, change pins and notes, or install plugins and build maps. If your browser warns about the certificate again when you didn't change anything, don't continue. Your AI key is never sent to the PC.";
