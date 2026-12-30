import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ClientWsMessageSchema } from '@mabelguide/sdk';
import type { z } from 'zod';
import { describe, expect, it } from 'vitest';

/* SETTINGS-17: the AI key and settings stay on the device. Nothing the web app sends the PC
 * (its WebSocket messages, its /api calls) has room for them. */

/* the AI settings' own field names (ai-settings.ts) */
const AI_FIELD = /^(apiKey|llmSettings|baseUrl|tokensPerDay|tokensPerMonth|keyNotCarried)$/;

/* every field name anywhere in a zod schema (zod 3's _def) */
function fieldNames(schema: z.ZodTypeAny): string[] {
    const def = schema._def as {
        typeName: string;
        shape?: () => Record<string, z.ZodTypeAny>;
        options?: z.ZodTypeAny[] | Map<unknown, z.ZodTypeAny>;
        innerType?: z.ZodTypeAny;
        type?: z.ZodTypeAny;
        schema?: z.ZodTypeAny;
        valueType?: z.ZodTypeAny;
    };
    if (def.typeName === 'ZodObject' && def.shape) {
        return Object.entries(def.shape()).flatMap(([k, v]) => [k, ...fieldNames(v)]);
    }
    const options = def.options instanceof Map ? [...def.options.values()] : def.options;
    const inner = [def.innerType, def.type, def.schema, def.valueType, ...(options ?? [])];
    return inner.filter((s): s is z.ZodTypeAny => s !== undefined).flatMap(fieldNames);
}

const SRC = import.meta.dirname;
function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return e.name === 'testing' ? [] : sourceFiles(p);
        return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
    });
}

/* hostSwitch.ts carries the settings to the same PC under its .local name in a URL fragment,
 * which the browser never sends to the server (hostSwitch.test.ts) */
const FRAGMENT_ONLY = new Set(['hostSwitch.ts']);

describe('the AI settings stay on the device', () => {
    it('SETTINGS-17: no WebSocket message the daemon takes has a field for them', () => {
        const names = fieldNames(ClientWsMessageSchema);
        expect(names).toEqual(expect.arrayContaining(['type', 'token', 'gameId']));
        expect(names.filter(n => AI_FIELD.test(n))).toEqual([]);
    });

    it('SETTINGS-17: no code that talks to the PC reads them', () => {
        const talksToPc = /['`]\/api\/|\.send\(/;
        const readsAiSettings = /\b(apiKey|llmSettings)\b/;
        const offenders = sourceFiles(SRC)
            .filter(f => !FRAGMENT_ONLY.has(path.basename(f)))
            .filter(f => {
                const text = readFileSync(f, 'utf8');
                return talksToPc.test(text) && readsAiSettings.test(text);
            })
            .map(f => path.relative(SRC, f));
        expect(offenders).toEqual([]);
        expect(sourceFiles(SRC).some(f => talksToPc.test(readFileSync(f, 'utf8')))).toBe(true);
    });
});
