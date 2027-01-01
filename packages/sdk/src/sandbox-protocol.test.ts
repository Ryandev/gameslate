import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type { BuildSupport } from './plugin/contract.js';
import { SandboxSourceSchema } from './sandbox-protocol-schema.js';

/* the contract's hand-written type and the schema must stay the same shape, both ways */
type SchemaBuild = z.infer<typeof SandboxSourceSchema>['supportedBuildIds'][number][1];
const toContract = (b: SchemaBuild): BuildSupport => b;
const toSchema = (b: BuildSupport): SchemaBuild => b;

const source = (build: object) => ({
    gameId: 'g',
    stateSchemaVersion: 2,
    capabilities: ['location'],
    supportedBuildIds: [['NM8E.0', build]],
    executableHints: [],
});

describe('SandboxSourceSchema', () => {
    it('has the same build shape as the contract', () => {
        const build = { region: 'us', ramAnchor: { romOffset: 0, ramAddress: 0x80000000 } };
        expect(toSchema(toContract(build))).toBe(build);
    });

    /* zod drops keys a schema doesn't name: an anchor left out here would never reach the search */
    it("keeps a build's N64 RAM anchor", () => {
        const anchor = { romOffset: 0x1300, ramAddress: 0x80042f50 };
        const parsed = SandboxSourceSchema.parse(source({ region: 'us', ramAnchor: anchor }));
        expect(parsed.supportedBuildIds[0]?.[1].ramAnchor).toEqual(anchor);
    });

    it.each([
        ['an unaligned ROM offset', { romOffset: 0x1302, ramAddress: 0x80042f50 }],
        ['a RAM address outside KSEG0 RAM', { romOffset: 0x1300, ramAddress: 0x00042f50 }],
        ['a RAM address past 8 MB', { romOffset: 0x1300, ramAddress: 0x80800000 }],
        /* the search matches only word-aligned: this anchor would never be found */
        ['an unaligned RAM address', { romOffset: 0x1300, ramAddress: 0x80042f52 }],
        ['64 bytes running past the end of RAM', { romOffset: 0x1300, ramAddress: 0x807ffff0 }],
    ])('refuses %s', (_what, ramAnchor) => {
        expect(SandboxSourceSchema.safeParse(source({ region: 'us', ramAnchor })).success).toBe(
            false,
        );
    });
});
