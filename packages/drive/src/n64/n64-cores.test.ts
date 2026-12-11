import { describe, expect, it } from 'vitest';
import { N64_CORES, n64CoreOf, parseCoreOptions } from './n64-cores.js';
import { coreOptionsFor } from './tas-run.js';

describe('N64 cores for drive tas', () => {
    it('knows a core by its library file', () => {
        expect(n64CoreOf('/x/stable-cores/parallel_n64_libretro.so').name).toBe('parallel-n64');
        expect(n64CoreOf('mupen64plus_next_libretro.dll').name).toBe('mupen64plus-next');
        expect(() => n64CoreOf('/x/gopher64.so')).toThrow(/isn't a core drive tas knows/);
    });

    it("reads RetroArch's core-options lines", () => {
        expect(parseCoreOptions('# mine\nparallel-n64-rspplugin = "hle"\n\n a-b = "1" \n')).toEqual(
            {
                'parallel-n64-rspplugin': 'hle',
                'a-b': '1',
            },
        );
        expect(() => parseCoreOptions('parallel-n64-rspplugin hle')).toThrow(/isn't key = "value"/);
    });

    it("lays the caller's options over the core's, but not over the stick's", () => {
        const parallel = N64_CORES.parallel_n64;
        if (!parallel) throw new Error('parallel_n64 missing');
        const options = coreOptionsFor(parallel, { 'parallel-n64-rspplugin': 'hle' });
        expect(options['parallel-n64-rspplugin']).toBe('hle');
        expect(options['parallel-n64-astick-sensitivity']).toBe('200');
        expect(() =>
            coreOptionsFor(parallel, { 'parallel-n64-astick-sensitivity': '100' }),
        ).toThrow(/break the stick conversion/);
    });

    /* the replay sends mupen64plus-next's C buttons as alt-map's RetroPad buttons */
    it("keeps mupen64plus-next's independent C buttons", () => {
        const mupen = N64_CORES.mupen64plus_next;
        if (!mupen) throw new Error('mupen64plus_next missing');
        expect(() => coreOptionsFor(mupen, { 'mupen64plus-alt-map': 'False' })).toThrow(
            /alt-map = "False" would break/,
        );
    });

    /* the replay sends parallel-n64's C buttons on the right stick, its default map */
    it("keeps parallel-n64's C buttons on the right stick", () => {
        const parallel = N64_CORES.parallel_n64;
        if (!parallel) throw new Error('parallel_n64 missing');
        expect(parallel.options['parallel-n64-alt-map']).toBe('disabled');
        expect(() => coreOptionsFor(parallel, { 'parallel-n64-alt-map': 'enabled' })).toThrow(
            /alt-map = "enabled" would break/,
        );
    });
});
