import fs from 'node:fs';
import path from 'node:path';
import { expandEnv, VerifySpecSchema } from '@gameslate/sdk/host';
import { describe, expect, it } from 'vitest';

/*
 * The repo's own `gameslate-plugin verify` specs: machine paths come from `${NAME}`s, and the
 * GameSlate bundle is this repo's, relative to the spec (the loader resolves it against the file).
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const GAMES = path.join(ROOT, 'games');
const specFiles = fs
    .readdirSync(GAMES)
    .map(game => path.join(GAMES, game, 'verify'))
    .filter(dir => fs.existsSync(dir))
    .flatMap(dir =>
        fs
            .readdirSync(dir)
            .filter(f => f.endsWith('.json'))
            .map(f => path.join(dir, f)),
    );
const ENV = { GOPHER64: '/emu/gopher64', N64_ROMS: '/roms' };
const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

describe('games/*/verify specs', () => {
    it('exist', () => {
        expect(specFiles.length).toBeGreaterThan(0);
    });
    it.each(specFiles.map(f => [path.relative(ROOT, f), f]))('%s', (_, file) => {
        const spec = VerifySpecSchema.parse(expandEnv(read(file), ENV));
        expect(path.resolve(path.dirname(file), spec.gameslate ?? '')).toBe(
            path.join(ROOT, 'dist/gameslate.mjs'),
        );
        expect(spec.emulator?.command[0]).toBe(ENV.GOPHER64);
        expect(spec.emulator?.command[1]?.startsWith(`${ENV.N64_ROMS}/`)).toBe(true);
        expect(() => expandEnv(read(file), {})).toThrow(/GOPHER64|N64_ROMS/);
    });
});
