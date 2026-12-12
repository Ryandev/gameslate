import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { expandEnv, VerifySpecSchema } from '@gameslate/sdk/host';
import { describe, expect, it } from 'vitest';

/*
 * The repo's `gameslate-plugin verify` specs (verify/*.json): machine paths, GameSlate's bundle
 * included, come from `${NAME}`s set on the machine that runs them, listed in .env.local.example.
 * Why: gameslate-shipofharkinian's test (2026-12-07); gameslate-n64 had 14 specs and no check.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const VERIFY = path.join(ROOT, 'verify');
const NAME = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/** The `${NAME}`s a spec uses, once each. */
export function specVariables(text: string): string[] {
    return [...new Set([...text.matchAll(NAME)].flatMap(m => (m[1] ? [m[1]] : [])))];
}

/** What's wrong with a spec's text: a schema failure, a path written in, a variable not listed. */
export function specProblems(text: string, listed: ReadonlySet<string>): string[] {
    const names = specVariables(text);
    const raw: unknown = JSON.parse(text);
    const problems = names
        .filter(n => !listed.has(n))
        .map(n => `\${${n}} isn't in .env.local.example`);
    const set = Object.fromEntries(names.map(n => [n, `/set/${n}`]));
    const parsed = VerifySpecSchema.safeParse(expandEnv(raw, set));
    if (!parsed.success) problems.push(`invalid: ${parsed.error.issues[0]?.message ?? 'schema'}`);
    else if (parsed.data.gameslate !== undefined && !parsed.data.gameslate.startsWith('/set/'))
        problems.push('gameslate is written in: use ${GAMESLATE}');
    const command = parsed.success
        ? (parsed.data.emulator?.command[0] ?? parsed.data.retroarch?.binary)
        : undefined;
    if (command !== undefined && !command.startsWith('/set/'))
        problems.push(`the emulator ${command} is written in: use a \${NAME}`);
    return problems;
}

const specFiles = fs.existsSync(VERIFY)
    ? fs.readdirSync(VERIFY).filter(f => f.endsWith('.json'))
    : [];
const listed = new Set(
    Object.keys(parseEnv(fs.readFileSync(path.join(ROOT, '.env.local.example'), 'utf8'))),
);

describe('verify specs', () => {
    const spec = (gameslate: string, emulator: string) =>
        JSON.stringify({
            game: 'g',
            gameslate,
            emulator: { command: [emulator, '${ROMS}/game.bin'] },
            expect: { phase: 'in_stage' },
        });

    it.each([
        ['every path from the environment', spec('${GAMESLATE}', '${RETROARCH}'), []],
        [
            'the bundle written in',
            spec('/opt/gs/gameslate.mjs', '${RETROARCH}'),
            ['gameslate is written in: use ${GAMESLATE}'],
        ],
        [
            'the emulator written in',
            spec('${GAMESLATE}', '/usr/bin/retroarch'),
            ['the emulator /usr/bin/retroarch is written in: use a ${NAME}'],
        ],
        [
            'a variable not listed',
            spec('${GAMESLATE}', '${MY_EMU}'),
            ["${MY_EMU} isn't in .env.local.example"],
        ],
    ])('%s', (_, text, problems) => {
        expect(specProblems(text, new Set(['GAMESLATE', 'RETROARCH', 'ROMS']))).toEqual(problems);
    });

    it.each(specFiles)(
        '%s takes its paths from listed variables, and runs nowhere without them',
        file => {
            const text = fs.readFileSync(path.join(VERIFY, file), 'utf8');
            expect(specProblems(text, listed)).toEqual([]);
            if (specVariables(text).length > 0)
                expect(() => expandEnv(JSON.parse(text), {})).toThrow(/isn't set/);
        },
    );
});
