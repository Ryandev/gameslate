import { z } from 'zod';
import { PAD_IDS } from './index.js';

export const PadIdSchema = z.enum(PAD_IDS);
export type PadId = z.infer<typeof PadIdSchema>;
