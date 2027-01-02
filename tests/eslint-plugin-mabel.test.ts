import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, describe, it } from 'vitest';
import plugin from '../tools/eslint-plugin-mabel.mjs';

/* RuleTester finds the test runner's globals; vitest's are imports, so hand them over */
Object.assign(RuleTester, { afterAll, describe, it });

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2022, sourceType: 'module' } });
const rules = plugin.rules;

describe('mabel/no-manual-guard', () => {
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

describe('mabel/short-name', () => {
    const typescript = new RuleTester({ languageOptions: { parser: tseslint.parser } });
    const short = { messageId: 'short' };
    const options = [{ exceptions: ['x', '_'] }];
    typescript.run('short-name', rules['short-name'], {
        valid: [
            { code: 'const { seconds, x, _ } = time;', options },
            /* id-length reports these itself */
            'const { s: t } = time;',
            'const { s = 1 } = time;',
            /* fills a name made elsewhere */
            '({ s } = time);',
            'for ([{ s }] of times) use(s);',
            /* a data field, and names that hold no value */
            'const time = { s };',
            'type Wait = (s: number) => void;',
            "import { z } from 'zod';",
            'class Time { constructor(s: number) {} }',
        ],
        invalid: [
            { code: 'const { s } = time;', errors: [short] },
            { code: 'const { x } = time;', errors: [short] },
            { code: 'const { x, s } = time;', options, errors: [short] },
            { code: 'const { time: { s } } = game;', errors: [short] },
            { code: 'const wait = ({ s }) => s;', errors: [short] },
            { code: 'for (const { s } of times) use(s);', errors: [short] },
            { code: 'class Time { constructor(private s: number) {} }', errors: [short] },
        ],
    });
});

describe('mabel/catch-recovers', () => {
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

describe('mabel/no-ignored-result', () => {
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
    const ok = (code: string, name?: string) => ({
        code: prelude + code,
        filename: 'file.ts',
        ...(name ? { name } : {}),
    });
    const bad = (code: string, messageId = 'ignored', name?: string) => ({
        code: prelude + code,
        filename: 'file.ts',
        errors: [{ messageId }],
        ...(name ? { name } : {}),
    });
    const emitter = "declare const em: import('node:events').EventEmitter; ";
    const response = "declare const res: import('node:http').ServerResponse; ";
    const server = "declare const srv: import('node:http').Server; ";
    const writable = "declare const w: import('node:stream').Writable; ";
    const buffer = 'declare const buf: Buffer; ';
    typed.run('no-ignored-result', rules['no-ignored-result'], {
        valid: [
            ok('act();', 'IGNORED-01: a call that answers nothing'),
            ok('never();'),
            /* the allow list: a mutator's return is not wanted */
            ok('arr.push(1);'),
            ok('arr.splice(0, 1);'),
            ok('m.set("a", 1);'),
            ok('set.add(1);'),
            ok('process.stdout.write("x");'),
            /* IGNORED-04: by the receiver's type, the calls whose result nobody needs */
            ok(
                emitter +
                    'em.on("x", act); em.once("x", act); em.off("x", act); em.addListener("x", act); em.removeListener("x", act); em.removeAllListeners(); em.setMaxListeners(1);',
                'IGNORED-04: an emitter returns itself',
            ),
            ok(server + 'srv.on("x", act);', 'IGNORED-04: a subclass of EventEmitter is one'),
            ok(
                response +
                    'res.writeHead(200); res.end(); res.destroy(); res.setHeader("a", "b"); res.on("x", act);',
                'IGNORED-04: a response',
            ),
            ok(writable + 'w.end(); w.destroy(); w.on("x", act);', 'IGNORED-04: a writable'),
            ok(
                buffer +
                    'buf.writeUInt8(1, 0); buf.writeUInt16LE(1, 0); buf.writeUInt32LE(1, 0); buf.writeInt32BE(1, 0); buf.writeDoubleLE(1, 0); buf.writeFloatBE(1, 0); buf.writeBigUInt64LE(1n, 0);',
                'IGNORED-04: a Buffer write answers the next offset',
            ),
            ok(
                buffer +
                    'buf.writeUint8(1, 0); buf.writeUint16LE(1, 0); buf.writeBigUint64LE(1n, 0);',
                "IGNORED-04: Node's lower-case aliases are the same writes",
            ),
            ok(
                'declare const h: () => void | Promise<void>; h();',
                'IGNORED-01: nothing or a promise is never a value',
            ),
            ok(
                '// the result is only a count\nconst f = () => void act();',
                'IGNORED-02: a reason above an arrow body',
            ),
            ok('m.delete("a"); set.delete(1);', 'IGNORED-04: a Map or Set delete'),
            ok(emitter + 'em.emit("x");', 'IGNORED-04: emit answers whether anything listened'),
            ok('arr.pop(); arr.shift(); arr.copyWithin(0, 1);', 'IGNORED-04: pop and shift drain'),
            ok(
                buffer + 'buf.fill(0); buf.copy(buf, 0, 0, 1); buf.write("x");',
                'IGNORED-04: a Buffer fill and copy',
            ),
            ok('process.kill(1, "SIGTERM");', 'IGNORED-04: process.kill'),
            ok(
                "declare const child: import('node:child_process').ChildProcess; child.kill();",
                'IGNORED-04: a child process kill',
            ),
            ok('Object.assign({}, {});', 'IGNORED-04: Object.assign into a target'),
            ok('setTimeout(act, 1);', 'IGNORED-04: a timer nobody cancels'),
            ok(
                "declare const sock: import('node:dgram').Socket; sock.close(); sock.unref(); sock.setRecvBufferSize(1);",
                'IGNORED-04: a socket answers itself',
            ),
            ok(
                "declare const timer: NodeJS.Timeout; timer.unref(); declare const nets: import('node:net').Server; nets.close(); nets.unref();",
                'IGNORED-04: a timer and a server answer themselves',
            ),
            ok(
                "declare const hash: import('node:crypto').Hash; hash.update('x');",
                'IGNORED-04: a hash update answers the hash',
            ),
            ok(
                'declare const maybe: number[] | undefined; maybe?.push(1); maybe?.splice(0, 1);',
                'IGNORED-04: an optional receiver is still a receiver',
            ),
            ok(
                'Atomics.store(new Int32Array(1), 0, 1); Reflect.set({}, "a", 1); Object.defineProperty({}, "a", {});',
                'IGNORED-04: a store, a reflect set, a define',
            ),
            ok(
                'declare const el: HTMLElement; el.appendChild(el); el.style.removeProperty("a");',
                'IGNORED-04: a DOM append and a style removal',
            ),
            ok(
                "import { pipeline } from 'node:stream'; import { execFile } from 'node:child_process'; pipeline(process.stdin, process.stdout, () => {}); execFile('x', () => {});",
                'IGNORED-04: a callback pipeline and execFile',
            ),
            ok(
                'declare function none(): Promise<void>; async function f() { await Promise.all([none(), none()]); }',
                'IGNORED-04: all of promises of nothing yields nothing',
            ),
            ok(
                'declare class Chain { add(): this; } declare const chain: Chain; chain.add();',
                'IGNORED-04: a method that returns its receiver, whoever wrote it',
            ),
            /* IGNORED-05: mkdir is Node's, found by where it is declared */
            ok(
                "import * as fs from 'node:fs'; fs.mkdirSync('a'); fs.mkdirSync('a', { recursive: true });",
                'IGNORED-05: fs.mkdirSync',
            ),
            ok(
                "import { mkdir } from 'node:fs/promises'; async function f() { await mkdir('a', { recursive: true }); }",
                'IGNORED-05: fs/promises mkdir',
            ),
            /* IGNORED-02: dropped on purpose, with the reason on the line above */
            ok(
                '// the verdict is logged by load itself\nvoid load();',
                'IGNORED-02: a line comment',
            ),
            ok(
                '/* the verdict is logged by load itself */\nvoid load();',
                'IGNORED-02: a block comment',
            ),
            ok(
                '// a longer reason that\n// runs over two lines\nvoid load();',
                'IGNORED-02: the last line of a comment',
            ),
            ok(
                '// the reload runs on its own; its failure is reported there\nvoid later();',
                'IGNORED-02: a promise dropped on purpose',
            ),
            ok('const kept = load(); act();'),
            /* a promise left alone is no-floating-promises' to report, not this rule's */
            ok('later();', "IGNORED-01: a promise is no-floating-promises' to report"),
            ok('declare const o: { f?: () => void }; o.f?.();'),
        ],
        invalid: [
            /* a pure call used as if it mutated */
            bad('s.trim();', 'ignored', 'IGNORED-01: a pure call'),
            bad('arr.filter(n => n > 1);'),
            bad('arr.slice(1);'),
            /* a dropped Result-like */
            bad('load();', 'ignored', 'IGNORED-01: a dropped Result'),
            /* the allow list goes by receiver: a user's own push or set is not a mutator */
            bad('declare const own: { push(n: number): number }; own.push(1);'),
            bad('declare const own: { set(): R }; own.set();'),
            bad('declare const own: { write(): R }; own.write();'),
            /* IGNORED-04: our own on, end, destroy, delete or write* is not Node's */
            bad(
                'declare const own: { on(): R }; own.on();',
                'ignored',
                'IGNORED-04: an own on() is not an emitter',
            ),
            bad('declare const own: { end(): R }; own.end();'),
            bad('declare const own: { destroy(): R }; own.destroy();'),
            bad('declare const own: { delete(): R }; own.delete();'),
            bad('declare const own: { writeUInt8(): R }; own.writeUInt8();'),
            bad('declare const own: { writeHead(): R }; own.writeHead();'),
            bad('declare const own: { pop(): R }; own.pop();'),
            bad('declare const own: { kill(): R }; own.kill();'),
            bad('declare const own: { close(): R }; own.close();'),
            bad('declare const own: { fill(): R }; own.fill();'),
            bad('declare const own: { emit(): R }; own.emit();'),
            bad('declare const own: { update(): R }; own.update();'),
            bad('declare const own: { appendChild(): R }; own.appendChild();'),
            bad(
                'async function f() { await Promise.all([later(), later()]); }',
                'ignored',
                'IGNORED-04: all of promises of results is results',
            ),
            bad(
                'declare class Writable { end(): R; } declare const own: Writable; own.end(); export {};',
                'ignored',
                "IGNORED-04: our own class named like Node's is not Node's",
            ),
            bad(
                'declare class Map<K, V> { delete(k: K): R; } declare const own: Map<string, number>; own.delete("a"); export {};',
                'ignored',
                "IGNORED-04: our own Map is not the library's",
            ),
            /* IGNORED-05: our own mkdir answers a Result, whatever it is called on */
            bad(
                'declare const store: { mkdir(p: string): R }; store.mkdir("a");',
                'ignored',
                'IGNORED-05: a store.mkdir is not the fs one',
            ),
            bad('declare const store: { mkdirSync(p: string): R }; store.mkdirSync("a");'),
            /* an awaited promise statement is judged by what it yields */
            bad('async function f() { await later(); }'),
            /* an optional call is still a call */
            bad('declare const o: { f?: () => R }; o.f?.();'),
            /* IGNORED-03: a void with no reason above it is an error */
            bad('void load();', 'voidBare', 'IGNORED-03: no comment'),
            bad('void later();', 'voidBare', 'IGNORED-03: a promise, no comment'),
            bad('void act();', 'voidBare', 'IGNORED-03: a void result, no comment'),
            bad(
                'act(); // done\nvoid load();',
                'voidBare',
                "IGNORED-03: a trailing comment is the line before's",
            ),
            bad('// far above\n\nvoid load();', 'voidBare', 'IGNORED-03: a blank line between'),
            bad('//\nvoid load();', 'voidBare', 'IGNORED-03: an empty comment'),
            bad('const f = () => void load();', 'voidBare', 'IGNORED-03: an arrow body'),
            bad('declare const c: boolean; c && void load();', 'voidBare', 'IGNORED-03: after &&'),
            bad(
                'declare const c: boolean; void (c ? load() : later());',
                'voidBare',
                'IGNORED-03: a void of a choice of calls',
            ),
        ],
    });
});

describe('mabel/no-spread-call', () => {
    const ok = (code: string, name: string) => ({ code, filename: 'file.ts', name });
    const bad = (code: string, name: string) => ({
        code,
        filename: 'file.ts',
        name,
        errors: [{ messageId: 'unbounded' }],
    });
    tester.run('no-spread-call', rules['no-spread-call'], {
        valid: [
            ok('const a = [...xs, 1];', 'SDKREACH-05: an array spread'),
            ok('const o = { ...base, x: 1 };', 'SDKREACH-05: an object spread'),
            ok('const f = (...xs) => xs.length;', 'SDKREACH-05: a rest parameter'),
            ok('const [h, ...t] = xs;', 'SDKREACH-05: a rest in a pattern'),
            ok('Math.max.apply(null, [1, 2]);', 'SDKREACH-05: .apply with an array literal'),
            ok('Reflect.apply(f, null, [1, 2]);', 'SDKREACH-05: Reflect.apply, literal list'),
            ok(
                '/* spread-ok: an [x, y] pair */\nconst m = Math.min(...xy);',
                'SDKREACH-05: a marked statement',
            ),
        ],
        invalid: [
            bad('a.push(...x);', 'SDKREACH-05: push(...x)'),
            bad('const d = new Date(...p);', 'SDKREACH-05: new X(...a)'),
            bad('Math.max.apply(null, xs);', 'SDKREACH-05: .apply with a non-literal list'),
            bad('Reflect.apply(f, null, xs);', 'SDKREACH-05: Reflect.apply'),
            bad('Reflect.construct(F, xs);', 'SDKREACH-05: Reflect.construct'),
            bad(
                '/* spread-ok: */\nconst m = Math.min(...xy);',
                'SDKREACH-05: a marker without a reason',
            ),
        ],
    });
});

describe('mabel/no-debug-module', () => {
    const ok = (code: string, name: string) => ({ code, name });
    const bad = (code: string, name: string) => ({ code, name, errors: [{ messageId: 'debug' }] });
    tester.run('no-debug-module', rules['no-debug-module'], {
        valid: [
            ok("const z = require('zod');", 'SDKREACH-04: another module'),
            ok("const d = () => import('debugger');", 'SDKREACH-04: a lookalike name'),
            ok("const d = () => import('./debug');", 'SDKREACH-04: a relative path'),
            ok('const d = () => import(name);', 'SDKREACH-04: a computed specifier'),
            ok("const r = other.require('debug');", 'SDKREACH-04: a method named require'),
        ],
        invalid: [
            bad("const d = require('debug');", 'SDKREACH-04: require'),
            bad("const d = require('debug/src/browser');", 'SDKREACH-04: require of a subpath'),
            bad("const d = () => import('debug');", 'SDKREACH-04: a dynamic import'),
            bad("const d = () => import('debug/src/node');", 'SDKREACH-04: a dynamic subpath'),
            bad('const d = require(`debug`);', 'SDKREACH-04: a template literal'),
        ],
    });
});
