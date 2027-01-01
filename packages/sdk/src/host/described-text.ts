import { z } from 'zod';
import { guard } from '../guard.js';
import { PackDataSchema } from '../pack/pack.js';
import {
    PluginFactsSchema,
    SandboxDescriptionSchema,
    SandboxSourceSchema,
    SOURCE_FACTS_LIMITS,
    type SandboxDescription,
    type SourceFacts,
} from '../sandbox-protocol.js';

/*
 * What a plugin's `describe` returned, checked. It is parsed on the daemon's thread, outside the
 * sandbox and its time, so what it may cost is bounded first: by its length, by how many values it
 * holds and how deep, by how many faults are found in it, and by telling only the first.
 */

/** The most a plugin may describe, beside the released plugins' most (2027-01-01, PlayStation's 21
 * games: 3.3 million characters, 183,000 values). */
export const DESCRIBED_LIMITS = {
    chars: 8 * 1024 * 1024,
    values: 500_000,
    /* one value inside another: each fault found keeps the whole way to it (the most of a released
     * plugin: 35) */
    depth: 100,
    /* made as one pack is checked, right or wrong: each branch a union tries and leaves makes its own
     * (the most of a released plugin: 117,000) */
    issuesInOne: 200_000,
} as const;

/* how much of an issue is told: its words can hold the plugin's own */
const ISSUE_CHARS = 200;

/* refuses a description of too many values, or of one too deep in the others, and looks no further */
function guardSize(described: unknown): void {
    let layer = [described];
    let counted = 0;
    for (let depth = 0; layer.length > 0; depth++) {
        guard(
            depth <= DESCRIBED_LIMITS.depth,
            `it describes values more than ${DESCRIBED_LIMITS.depth} deep in one another`,
        );
        const inside: unknown[] = [];
        for (const value of layer) {
            counted++;
            if (typeof value !== 'object' || value === null) continue;
            for (const inner of Object.values(value)) inside.push(inner);
            guard(
                counted + inside.length <= DESCRIBED_LIMITS.values,
                `it describes more than ${DESCRIBED_LIMITS.values} values`,
            );
        }
        layer = inside;
    }
}

/* zod's own message writes every issue out, which for a million of them is no message at all */
function parsedOrFirstIssue<T>(
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    value: unknown,
    at = '',
): T {
    let made = 0;
    const parsed = schema.safeParse(value, {
        /* asked for each issue as it is made, so a throw here ends the check */
        errorMap: (_issue, { defaultError }) => {
            made++;
            guard(
                made <= DESCRIBED_LIMITS.issuesInOne,
                'what it describes is wrong in too many places',
            );
            return { message: defaultError };
        },
    });
    if (parsed.success) return parsed.data;
    const issue = parsed.error.issues[0];
    const said = `${at}${issue?.path.join('.')}: ${issue?.message}`;
    throw new Error(`what it describes is wrong (${said.slice(0, ISSUE_CHARS)})`);
}

/* the description with its packs and sources still unchecked: each is checked by itself, so the first
 * that is wrong ends the check */
const OutlineSchema = z.object({
    id: SandboxDescriptionSchema.shape.id,
    packs: z.array(z.unknown()).max(SOURCE_FACTS_LIMITS.gamesPerPlugin),
    sources: z
        .array(z.unknown())
        .max(SOURCE_FACTS_LIMITS.gamesPerPlugin * SOURCE_FACTS_LIMITS.sourcesPerGame),
});

export function parseDescribed(text: string): SandboxDescription {
    guard(
        text.length <= DESCRIBED_LIMITS.chars,
        `it describes itself in ${text.length} characters, over the limit of ${DESCRIBED_LIMITS.chars}`,
    );
    let described: unknown;
    try {
        described = JSON.parse(text);
    } catch {
        throw new Error('what it describes is not JSON');
    }
    guardSize(described);
    const outline = parsedOrFirstIssue(OutlineSchema, described);
    return {
        id: outline.id,
        packs: outline.packs.map((pack, i) =>
            parsedOrFirstIssue(PackDataSchema, pack, `packs.${i}.`),
        ),
        sources: outline.sources.map((source, i) =>
            parsedOrFirstIssue(SandboxSourceSchema, source, `sources.${i}.`),
        ),
    };
}

export const factsOf = (description: SandboxDescription): SourceFacts[] =>
    parsedOrFirstIssue(PluginFactsSchema, description.sources);
