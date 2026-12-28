import debug from 'debug';
import { describe, expect, it } from 'vitest';
import { logUnnamedCell, logUnnamedCells } from './unnamed-cell-log.js';

describe('MAP-153: an actor cell no layer names is logged once on the PC', () => {
    it('says it once per cell under gameslate:map', () => {
        const lines: string[] = [];
        const before = debug.log;
        debug.log = (...args: unknown[]) => void lines.push(args.join(' '));
        debug.enable('gameslate:map');
        try {
            logUnnamedCell('dungeon-9');
            logUnnamedCell('dungeon-9');
            logUnnamedCell('other-2');
            logUnnamedCells(
                [{ id: 'a', label: 'A', x: 0, y: 0, z: 0, cell: 'third-3' }],
                [{ exploredWhen: {} }],
            );
            expect(lines.filter(l => l.includes('third-3'))).toHaveLength(1);
            expect(lines.filter(l => l.includes('dungeon-9'))).toHaveLength(1);
            expect(lines.filter(l => l.includes('other-2'))).toHaveLength(1);
        } finally {
            debug.disable();
            debug.log = before;
        }
    });
});
