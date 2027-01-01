import { z } from 'zod';

/** POST /api/pairing/rename. `id` is the device to name, sent by the PC and the primary device
 * only: any other device names itself, and which one it is comes from its session. An empty name
 * takes the typed one away. */
export const PairingRenameBodySchema = z
    .object({ id: z.string().max(64).optional(), name: z.string() })
    .strict();
