import { readFileSync } from 'node:fs';
import { PyFloat } from './py.js';

/*
 * json.load() as Python sees it. Numbers keep Python's typing: a literal written with a point or
 * exponent becomes a PyFloat, so values carried through to output keep "12" vs "12.0". Objects
 * come back either as Maps in file order (pyJsonLoads, for load → modify → dump round trips) or
 * as plain objects (parsePyJson, for data read through zod schemas).
 */

export type PyJsonScalar = null | boolean | string | number | PyFloat;
/** Objects as Maps, in file order; a duplicate key keeps its first position and last value. */
export type PyJsonMap = PyJsonScalar | PyJsonMap[] | Map<string, PyJsonMap>;
/** Objects as plain JavaScript objects. */
export type PyJson = PyJsonScalar | PyJson[] | PyJsonObject;
export interface PyJsonObject {
    [key: string]: PyJson;
}

/**
 * For plain objects: 'strict' refuses objects whose key order JavaScript would change (it lists
 * integer-like keys first, ascending); 'lookup' accepts them, for data only ever indexed by key.
 */
export type KeyOrder = 'strict' | 'lookup';

const NUMBER_RE = /-?(?:0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
/* Only finds the token's end; JSON.parse then validates escapes and control characters. */
const STRING_RE = /"(?:[^"\\]|\\.)*"/y;
const WHITESPACE_RE = /[ \t\n\r]*/y;
const ARRAY_INDEX_RE = /^(?:0|[1-9]\d{0,8})$/;
const LITERALS: ReadonlyArray<readonly [string, PyJsonScalar]> = [
    ['true', true],
    ['false', false],
    ['null', null],
];

/** How the parser builds an object of type O out of values of type V. */
interface ObjectBuilder<V, O> {
    start(): O;
    set(target: O, key: string, value: V, fail: (what: string) => never): void;
}

class Parser<V, O extends V> {
    pos = 0;
    constructor(
        private readonly text: string,
        private readonly objects: () => { build: ObjectBuilder<V, O>; target: O },
        private readonly wrapArray: (items: V[]) => V,
        private readonly wrapScalar: (value: PyJsonScalar) => V,
    ) {}

    fail = (what: string): never => {
        throw new Error(`JSON: ${what} at offset ${this.pos}`);
    };

    skipWhitespace(): void {
        WHITESPACE_RE.lastIndex = this.pos;
        WHITESPACE_RE.exec(this.text);
        this.pos = WHITESPACE_RE.lastIndex;
    }

    private match(re: RegExp, what: string): RegExpExecArray {
        re.lastIndex = this.pos;
        const m = re.exec(this.text);
        if (m === null) return this.fail(`expected ${what}`);
        this.pos = re.lastIndex;
        return m;
    }

    private expect(ch: string): void {
        this.skipWhitespace();
        if (this.text[this.pos] !== ch) this.fail(`expected '${ch}'`);
        this.pos += 1;
    }

    private tryConsume(ch: string): boolean {
        this.skipWhitespace();
        if (this.text[this.pos] !== ch) return false;
        this.pos += 1;
        return true;
    }

    private string(): string {
        const parsed: unknown = JSON.parse(this.match(STRING_RE, 'a string')[0]);
        if (typeof parsed !== 'string') this.fail('bad string');
        return String(parsed);
    }

    private number(): number | PyFloat {
        const m = this.match(NUMBER_RE, 'a value');
        const value = Number(m[0]);
        if (m[1] !== undefined || m[2] !== undefined) return new PyFloat(value);
        if (!Number.isSafeInteger(value)) this.fail(`integer ${m[0]} exceeds 2^53`);
        return value;
    }

    private array(): V {
        const out: V[] = [];
        if (!this.tryConsume(']')) {
            do out.push(this.value());
            while (this.tryConsume(','));
            this.expect(']');
        }
        return this.wrapArray(out);
    }

    private object(): O {
        const { build, target } = this.objects();
        if (this.tryConsume('}')) return target;
        do {
            this.skipWhitespace();
            const key = this.string();
            this.expect(':');
            build.set(target, key, this.value(), this.fail);
        } while (this.tryConsume(','));
        this.expect('}');
        return target;
    }

    value(): V {
        this.skipWhitespace();
        const ch = this.text[this.pos];
        if (ch === '{' || ch === '[') {
            this.pos += 1;
            return ch === '{' ? this.object() : this.array();
        }
        if (ch === '"') return this.wrapScalar(this.string());
        for (const [word, v] of LITERALS) {
            if (this.text.startsWith(word, this.pos)) {
                this.pos += word.length;
                return this.wrapScalar(v);
            }
        }
        return this.wrapScalar(this.number());
    }

    parseAll(): V {
        const result = this.value();
        this.skipWhitespace();
        if (this.pos !== this.text.length) this.fail('trailing data');
        return result;
    }
}

const MAP_BUILDER: ObjectBuilder<PyJsonMap, Map<string, PyJsonMap>> = {
    start: () => new Map(),
    set: (target, key, value) => void target.set(key, value),
};

/*
 * JavaScript objects list integer-like keys first, ascending. In 'strict' mode a file whose keys
 * aren't already in that order would be silently reordered, so refuse it instead.
 */
function recordBuilder(keyOrder: KeyOrder): ObjectBuilder<PyJson, PyJsonObject> {
    let lastIndex = -1;
    let sawName = false;
    return {
        start: () => ({}),
        set(target, key, value, fail) {
            if (keyOrder === 'strict') {
                if (!ARRAY_INDEX_RE.test(key)) sawName = true;
                else if (sawName || Number(key) <= lastIndex) fail(`key "${key}" out of JS order`);
                else lastIndex = Number(key);
            }
            /* defineProperty, so a "__proto__" key is data, not the prototype. */
            Object.defineProperty(target, key, {
                value,
                enumerable: true,
                writable: true,
                configurable: true,
            });
        },
    };
}

const identity = <T>(v: T): T => v;

/** json.loads with objects as Maps in file order. */
export function pyJsonLoads(text: string): PyJsonMap {
    return new Parser<PyJsonMap, Map<string, PyJsonMap>>(
        text,
        () => ({ build: MAP_BUILDER, target: MAP_BUILDER.start() }),
        identity,
        identity,
    ).parseAll();
}

/** json.loads with objects as plain JavaScript objects. */
export function parsePyJson(text: string, keyOrder: KeyOrder = 'strict'): PyJson {
    return new Parser<PyJson, PyJsonObject>(
        text,
        () => {
            const build = recordBuilder(keyOrder);
            return { build, target: build.start() };
        },
        identity,
        identity,
    ).parseAll();
}

export const readPyJson = (file: string, keyOrder: KeyOrder = 'strict'): PyJson =>
    parsePyJson(readFileSync(file, 'utf-8'), keyOrder);
