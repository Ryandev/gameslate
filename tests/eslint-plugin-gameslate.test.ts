import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, describe, it } from 'vitest';
import plugin from '../tools/eslint-plugin-gameslate.mjs';

/* RuleTester finds the test runner's globals; vitest's are imports, so hand them over */
Object.assign(RuleTester, { afterAll, describe, it });

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2022, sourceType: 'module' } });
const rules = plugin.rules;

describe('gameslate/no-manual-guard', () => {
    tester.run('no-manual-guard', rules['no-manual-guard'], {
        valid: [
            'guard(x, "bad");',
            'if (!x) throw new TypeError("bad");',
            'if (!x) { log(); throw new Error("bad"); }',
            'if (!x) { throw new Error("bad"); } else { y(); }',
            'if (!x) throw makeError("bad");',
            'function f() { if (!x) return; }',
            'if (!x) throw new Error("bad", { cause: e });',
        ],
        invalid: [
            { code: 'if (!x) throw new Error("bad");', errors: [{ messageId: 'manual' }] },
            {
                code: 'if (x === 1) { throw new Error(`bad ${x}`); }',
                errors: [{ messageId: 'manual' }],
            },
        ],
    });
});

describe('gameslate/catch-recovers', () => {
    tester.run('catch-recovers', rules['catch-recovers'], {
        valid: [
            'try { f(); } catch (e) { throw e; }',
            'try { f(); } catch (e) { log(e); throw new Error("wrapped"); }',
            'try { f(); } catch { /* Recovered: the file is optional, so no notes. */ }',
            'try { f(); } catch (e) { /* Recovered: falls back to the default. */ log(e); x = 1; }',
            'try { f(); } catch (e) { // Reported: answers 500 and logs it\n res.status(500); }',
            'try { f(); } catch (e) { if (a) { throw e; } x = 1; }',
            'try { f(); } catch (e) { try { g(); } catch (e2) { throw e2; } /* Recovered: the outer one is handled. */ }',
        ],
        invalid: [
            { code: 'try { f(); } catch {}', errors: [{ messageId: 'silent' }] },
            { code: 'try { f(); } catch (e) { x = 1; }', errors: [{ messageId: 'silent' }] },
            {
                code: 'try { f(); } catch (e) { try { g(); } catch { h(); } }',
                errors: [{ messageId: 'silent' }, { messageId: 'silent' }],
            },
            /* a comment that is not a kind (a TODO, a directive) says nothing about the recovery */
            {
                code: 'try { f(); } catch (e) { /* TODO */ x = 1; }',
                errors: [{ messageId: 'silent' }],
            },
            {
                code: 'try { f(); } catch (e) { // eslint-disable-line no-console\n x = 1; }',
                errors: [{ messageId: 'silent' }],
            },
            /* a throw in a function made inside the catch runs later: the catch swallows */
            {
                code: 'try { f(); } catch (e) { later(() => { throw e; }); }',
                errors: [{ messageId: 'silent' }],
            },
            {
                code: 'try { f(); } catch (e) { later(function () { throw e; }); }',
                errors: [{ messageId: 'silent' }],
            },
            /* a throw in a nested try block is caught by that try */
            {
                code: 'try { f(); } catch (e) { try { if (bad) throw x; fallback(); } catch { /* Recovered: x */ } }',
                errors: [{ messageId: 'silent' }],
            },
            /* only the inner catch rethrows: the outer still swallows */
            {
                code: 'try { f(); } catch (e) { try { g(); } catch (e2) { throw e2; } x = 1; }',
                errors: [{ messageId: 'silent' }],
            },
        ],
    });
});

describe('gameslate/no-ignored-result', () => {
    /* the rule reads types, so it runs under the typed parser, on one default-project file */
    const typed = new RuleTester({
        languageOptions: {
            parser: tseslint.parser,
            parserOptions: {
                projectService: { allowDefaultProject: ['file.ts'] },
                tsconfigRootDir: new URL('..', import.meta.url).pathname,
            },
        },
    });
    const prelude = [
        'declare const s: string; declare const arr: number[];',
        'declare const m: Map<string, number>; declare const set: Set<number>;',
        'type R = { success: true } | { success: false };',
        'declare function load(): R; declare function act(): void; declare function never(): never;',
        'declare function later(): Promise<R>;',
        '',
    ].join('\n');
    const ok = (code: string) => ({ code: prelude + code, filename: 'file.ts' });
    const bad = (code: string) => ({
        code: prelude + code,
        filename: 'file.ts',
        errors: [{ messageId: 'ignored' }],
    });
    typed.run('no-ignored-result', rules['no-ignored-result'], {
        valid: [
            ok('act();'),
            ok('never();'),
            /* the allow list: a mutator's return is not wanted */
            ok('arr.push(1);'),
            ok('arr.splice(0, 1);'),
            ok('m.set("a", 1);'),
            ok('set.add(1);'),
            ok('process.stdout.write("x");'),
            ok(
                'declare const fsx: { mkdirSync(p: string): string | undefined }; fsx.mkdirSync("a");',
            ),
            /* dropped on purpose, or kept */
            ok('void load();'),
            ok('const kept = load(); act();'),
            /* a promise left alone is no-floating-promises' to report, not this rule's */
            ok('later();'),
            ok('declare const o: { f?: () => void }; o.f?.();'),
        ],
        invalid: [
            /* a pure call used as if it mutated */
            bad('s.trim();'),
            bad('arr.filter(n => n > 1);'),
            bad('arr.slice(1);'),
            /* a dropped Result-like */
            bad('load();'),
            /* the allow list goes by receiver: a user's own push or set is not a mutator */
            bad('declare const own: { push(n: number): number }; own.push(1);'),
            bad('declare const own: { set(): R }; own.set();'),
            bad('declare const own: { write(): R }; own.write();'),
            /* an awaited promise statement is judged by what it yields */
            bad('async function f() { await later(); }'),
            /* an optional call is still a call */
            bad('declare const o: { f?: () => R }; o.f?.();'),
        ],
    });
});
