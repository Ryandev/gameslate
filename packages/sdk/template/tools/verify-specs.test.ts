import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { expandEnv, VerifySpecSchema } from '@mabelguide/sdk/host';
import { describe, expect, it } from 'vitest';

/*
 * The repo's `mabel-plugin verify` specs (verify/*.json): machine paths, Mabel's bundle
 * included, come from `${NAME}`s set on the machine that runs them, listed in .env.local.example.
 * Why: mabelguide-shipofharkinian's test (2026-12-07); mabelguide-n64 had 14 specs and no check.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const VERIFY = path.join(ROOT, 'verify');
const NAME = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/** The `${NAME}`s a spec uses, once each. */
export function specVariables(text: string): string[] {
    return [...new Set([...text.matchAll(NAME)].flatMap(m => (m[1] ? [m[1]] : [])))];
}

/* an absolute or home path at the start of a value or after a space or `=` (`--config=/x`);
 * a URL's `://` isn't one, and a set variable expands to `/set/…` below */
const WRITTEN_PATH = /(?:^|[\s=])(?:~\/|\/(?!set\/)[^\s/])/;

/** Every string in a value with where it sits (`emulator.command[1]`). */
function strings(value: unknown, at = ''): Array<[string, string]> {
    if (typeof value === 'string') return [[at, value]];
    if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${at}[${i}]`));
    if (typeof value === 'object' && value !== null)
        return Object.entries(value).flatMap(([k, v]) => strings(v, at ? `${at}.${k}` : k));
    return [];
}

/** What's wrong with a spec's text: a schema failure, a path written in, a variable not listed. */
export function specProblems(text: string, listed: ReadonlySet<string>): string[] {
    const names = specVariables(text);
    const raw: unknown = JSON.parse(text);
    const problems = names
        .filter(n => !listed.has(n))
        .map(n => `\${${n}} isn't in .env.local.example`);
    const expanded = expandEnv(raw, Object.fromEntries(names.map(n => [n, `/set/${n}`])));
    const parsed = VerifySpecSchema.safeParse(expanded);
    if (!parsed.success) problems.push(`invalid: ${parsed.error.issues[0]?.message ?? 'schema'}`);
    /* a command found on the PATH (`retroarch`, `flatpak`) and a path relative to the spec are
     * the same on every machine; an absolute one is this machine's */
    for (const [at, value] of strings(expanded))
        if (WRITTEN_PATH.test(value))
            problems.push(`${at}: ${value} is written in: use a \${NAME}`);
    return problems;
}

const specFiles = fs.existsSync(VERIFY)
    ? fs.readdirSync(VERIFY).filter(f => f.endsWith('.json'))
    : [];
const listed = new Set(
    Object.keys(parseEnv(fs.readFileSync(path.join(ROOT, '.env.local.example'), 'utf8'))),
);

describe('verify specs', () => {
    const spec = (mabel: string, emulator: string) =>
        JSON.stringify({
            game: 'g',
            mabel,
            emulator: { command: [emulator, '${ROMS}/game.bin'] },
            expect: { phase: 'in_stage' },
        });

    it.each([
        ['every path from the environment', spec('${MABEL}', '${RETROARCH}'), []],
        ['an emulator on the PATH', spec('${MABEL}', 'retroarch'), []],
        [
            'the bundle written in',
            spec('/opt/gs/mabel.mjs', '${RETROARCH}'),
            ['mabel: /opt/gs/mabel.mjs is written in: use a ${NAME}'],
        ],
        [
            'the emulator written in',
            spec('${MABEL}', '/usr/bin/retroarch'),
            ['emulator.command[0]: /usr/bin/retroarch is written in: use a ${NAME}'],
        ],
        [
            'a path in a flag, deeper in',
            JSON.stringify({
                game: 'g',
                emulator: {
                    command: ['flatpak', 'run', 'org.libretro.RetroArch', '--config=~/ra.cfg'],
                    launchPrefix: ['/opt/mabel/bin/mabel', 'run', '--'],
                },
                ui: 'http://localhost:4310/',
                expect: { phase: 'in_stage' },
            }),
            [
                'emulator.command[3]: --config=~/ra.cfg is written in: use a ${NAME}',
                'emulator.launchPrefix[0]: /opt/mabel/bin/mabel is written in: use a ${NAME}',
            ],
        ],
        [
            'a variable not listed',
            spec('${MABEL}', '${MY_EMU}'),
            ["${MY_EMU} isn't in .env.local.example"],
        ],
    ])('%s', (_, text, problems) => {
        expect(specProblems(text, new Set(['MABEL', 'RETROARCH', 'ROMS']))).toEqual(problems);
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
