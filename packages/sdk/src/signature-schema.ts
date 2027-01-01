import { z } from 'zod';
import { MAX_PATTERN_BYTES, PATTERN_RE } from './signature.js';

export const SignatureSchema = z
    .object({
        pattern: z
            .string()
            .regex(PATTERN_RE, 'hex bytes separated by spaces, ?? for any byte')
            .refine(p => !p.startsWith('??'), 'must start with a fixed byte'),
        offset: z.number().int().min(-4096).max(4096).default(0),
        kind: z.enum(['match', 'rip32', 'abs32', 'abs64']),
        instructionEnd: z.number().int().min(0).max(16).default(0),
    })
    .strict()
    .refine(s => s.pattern.split(' ').length <= MAX_PATTERN_BYTES, 'pattern is too long');

export type Signature = z.input<typeof SignatureSchema>;
export type ParsedSignature = z.output<typeof SignatureSchema>;
