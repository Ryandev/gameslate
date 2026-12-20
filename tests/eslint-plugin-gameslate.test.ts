import { RuleTester } from 'eslint';
import { afterAll, describe, it } from 'vitest';
import plugin from '../tools/eslint-plugin-gameslate.mjs';

/* RuleTester finds the test runner's globals; vitest's are imports, so hand them over */
Object.assign(RuleTester, { afterAll, describe, it });

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2022, sourceType: 'module' } });
const rules = plugin.rules ?? {};

describe('gameslate/no-manual-guard', () => {
    tester.run('no-manual-guard', rules['no-manual-guard'], {
        valid: [
            'guard(x, "bad");',
            'if (!x) throw new TypeError("bad");',
            'if (!x) { log(); throw new Error("bad"); }',
            'if (!x) { throw new Error("bad"); } else { y(); }',
            'if (!x) throw makeError("bad");',
            'function f() { if (!x) return; }',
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
            'try { f(); } catch (e) { if (a) { throw e; } x = 1; }',
        ],
        invalid: [
            { code: 'try { f(); } catch {}', errors: [{ messageId: 'silent' }] },
            { code: 'try { f(); } catch (e) { x = 1; }', errors: [{ messageId: 'silent' }] },
            {
                code: 'try { f(); } catch (e) { try { g(); } catch { h(); } }',
                errors: [{ messageId: 'silent' }, { messageId: 'silent' }],
            },
        ],
    });
});
