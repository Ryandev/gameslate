import { z } from 'zod';
import { PAD_IDS } from './index.js';

/* Apart from `pads/index.ts` so that code drawing a pad bundles none of zod (TEMPLATE-36). */
export const PadIdSchema = z.enum(PAD_IDS);
