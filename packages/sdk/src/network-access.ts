import { z } from 'zod';

/*
 * Settings → Share with another device's switch, "Let other devices on this network connect"
 * (docs/specs/network-access.md). Off, GameSlate answers only the computer it runs on.
 */

const SwitchShape = {
    /** set by how GameSlate was started (a PC with no screen of its own): the switch can't
     * change it */
    fixed: z.boolean(),
    /** the PC's system, for the one note that differs: Windows' firewall asks about Node */
    pcOs: z.enum(['windows', 'other']),
    /** whether the asking connection is the PC's own (its socket's address is loopback):
     * only there can the switch be turned on, and only there does Share need the PC's
     * network link in place of the page's own address */
    here: z.boolean(),
    /** an address GameSlate should listen on and couldn't (its words), else null */
    problem: z.string().nullable(),
};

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
            ...SwitchShape,
        })
        .strict(),
    z.object({ lan: z.literal(false), link: z.null(), ...SwitchShape }).strict(),
]);
export type NetworkAccessResponse = z.infer<typeof NetworkAccessResponseSchema>;

/** POST /api/network: on only from the PC itself; off from any device. */
export const NetworkAccessBodySchema = z.object({ lan: z.boolean() }).strict();
export type NetworkAccessBody = z.infer<typeof NetworkAccessBodySchema>;
