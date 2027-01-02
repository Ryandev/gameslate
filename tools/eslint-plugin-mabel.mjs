/**
 * Mabel's own ESLint rules, the lint backing for `.claude/rules/code-quality.md` (guards,
 * catch blocks). Both start as capped warnings (`lint-caps.md`). Tested in
 * `tests/eslint-plugin-mabel.test.ts`.
 */
import ts from 'typescript';
import { spreadProblems } from '../packages/sdk/build/spread-limit.mjs';
import { noBareMinMax } from './eslint-rule-no-bare-min-max.mjs';

/**
 * `throw new Error(message)` with the message alone: `guard` can't carry a `{ cause }` (or any
 * second argument), so a throw that has one is not a guard to convert. (`throw Error(...)` without
 * `new` is not covered: both rules are about the shapes this repo writes.)
 */
const isErrorThrow = node =>
    node.type === 'ThrowStatement' &&
    node.argument.type === 'NewExpression' &&
    node.argument.callee.type === 'Identifier' &&
    node.argument.callee.name === 'Error' &&
    node.argument.arguments.length <= 1;

/** The one statement an `if` runs, whether or not it has braces. */
const onlyStatement = node =>
    node.type === 'BlockStatement' ? (node.body.length === 1 ? node.body[0] : null) : node;

const noManualGuard = {
    meta: {
        type: 'suggestion',
        schema: [],
        messages: {
            manual: 'Write this guard as guard(condition, message) or guardNotNull(value, message) from @mabelguide/sdk, not `if (...) throw new Error(...)` (.claude/rules/code-quality.md).',
        },
    },
    create(context) {
        return {
            IfStatement(node) {
                if (node.alternate) return;
                const only = onlyStatement(node.consequent);
                if (only && isErrorThrow(only)) context.report({ node, messageId: 'manual' });
            },
        };
    },
};

/** A catch's comment opens with one of the two kinds (`.claude/rules/fail-loud.md`). */
const COMMENT_KIND = /^[\s*]*(Recovered|Reported):/u;

const catchRecovers = {
    meta: {
        type: 'suggestion',
        schema: [],
        messages: {
            silent: 'A catch either rethrows or has a comment that starts `Recovered:` or `Reported:` and says how: no empty or silent catch (.claude/rules/fail-loud.md, "Catch blocks").',
        },
    },
    create(context) {
        const { sourceCode } = context;
        const rethrowing = new Set();
        const isFunction = node =>
            node.type === 'FunctionDeclaration' ||
            node.type === 'FunctionExpression' ||
            node.type === 'ArrowFunctionExpression';
        return {
            ThrowStatement(node) {
                /* The nearest catch the throw leaves the function through: a throw in a nested
                 * function runs later, and one in a nested `try` block is caught by that try. */
                let child = node;
                const ancestors = sourceCode.getAncestors(node);
                for (let i = ancestors.length - 1; i >= 0; i--) {
                    const parent = ancestors[i];
                    if (isFunction(parent)) return;
                    if (parent.type === 'TryStatement' && parent.block === child && parent.handler)
                        return;
                    if (parent.type === 'CatchClause') {
                        rethrowing.add(parent);
                        return;
                    }
                    child = parent;
                }
            },
            'CatchClause:exit'(node) {
                if (rethrowing.has(node)) return;
                /* a comment inside a nested catch is that catch's, not this one's */
                const own = c => {
                    for (let n = sourceCode.getNodeByRangeIndex(c.range[0]); n; n = n.parent) {
                        if (n === node) return true;
                        if (n.type === 'CatchClause') return false;
                    }
                    return false;
                };
                const comments = sourceCode.getCommentsInside(node.body).filter(own);
                if (comments.some(c => COMMENT_KIND.test(c.value))) return;
                context.report({ node, messageId: 'silent' });
            },
        };
    },
};

/**
 * Calls whose return nobody needs, by method name and the receiver's type name (or the name of a
 * type it extends): they mutate their receiver and return it, its size, the next offset or a
 * removed element. A method of our own with the same name is not on the list. The list is short on
 * purpose; each entry says what the call answers.
 */
const EMITTERS = ['EventEmitter'];
const BUFFERS = ['Buffer', 'Uint8Array'];
const WRITABLES = ['Writable', 'Duplex', 'OutgoingMessage', 'Http2ServerResponse'];
const MUTATORS = [
    [['set'], ['Map', 'WeakMap']],
    [['add'], ['Set', 'WeakSet']],
    [['delete'], ['Map', 'WeakMap', 'Set', 'WeakSet']],
    [
        ['push', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'pop', 'shift', 'copyWithin'],
        ['Array'],
    ],
    [['fill', 'copyWithin'], BUFFERS],
    /* `copy` answers how many bytes it copied */
    [['copy'], ['Buffer']],
    /* `kill` answers whether the signal was sent; a process that is gone is not news here */
    [['kill'], ['ChildProcess', 'Process']],
    [['assign', 'defineProperty'], ['ObjectConstructor']],
    [['set', 'defineProperty'], ['Reflect']],
    [['store'], ['Atomics']],
    /* a hash's `update` answers the hash, which the next call would use */
    [['update'], ['Hash', 'Hmac']],
    /* a DOM node's own children: the call answers the node just handed over */
    [['appendChild', 'removeChild', 'insertBefore'], ['Node']],
    [['removeProperty'], ['CSSStyleDeclaration']],
    /* an emitter's listener methods answer the emitter itself */
    [
        [
            'on',
            'once',
            'off',
            'addListener',
            'removeListener',
            'removeAllListeners',
            'setMaxListeners',
            'prependListener',
            'prependOnceListener',
            /* `emit` answers whether anything listened */
            'emit',
        ],
        EMITTERS,
    ],
    /* a stream's `write` answers whether to wait for drain; nothing here waits */
    [['write'], ['WriteStream', 'Socket', ...WRITABLES]],
    [['write'], ['Buffer']],
    /* `end` answers the stream, `destroy` the stream (or nothing), `writeHead` and `setHeader` the response */
    [['end'], WRITABLES],
    [['destroy'], [...WRITABLES, 'Readable']],
    [['writeHead'], ['ServerResponse', 'Http2ServerResponse']],
    [['setHeader'], ['OutgoingMessage', 'Http2ServerResponse']],
    /* a Buffer's `write*` answers the offset after what it wrote */
    [/^write(U?[Ii]nt|BigU?[Ii]nt|Float|Double)/u, ['Buffer']],
];

/**
 * Functions found by where they are declared, not by name on any receiver: `mkdir` answers the
 * first folder it made and a timer function its id, which nobody needs, but only Node's and the
 * platform's own. Our own `store.mkdir(): Result` is still reported.
 */
const PLATFORM_FUNCTIONS = [
    'mkdir',
    'mkdirSync',
    'setTimeout',
    'setImmediate',
    'pipeline',
    'execFile',
];
const PLATFORM_FILE = /[\\/](@types[\\/]node|typescript[\\/]lib)[\\/]/u;
const isPlatformFile = file => PLATFORM_FILE.test(file.fileName);

const NOTHING = ts => ts.TypeFlags.Void | ts.TypeFlags.Undefined | ts.TypeFlags.Never;

/** `await f()` and `f()?.g()` are the call as far as a dropped result goes. */
const unwrap = node => {
    let current = node;
    for (;;) {
        if (current.type === 'ChainExpression') current = current.expression;
        else if (current.type === 'AwaitExpression') current = current.argument;
        else return current;
    }
};

const typeNames = type =>
    type.isIntersection()
        ? type.types.flatMap(typeNames)
        : [(type.getSymbol() ?? type.aliasSymbol)?.getName() ?? ''];

/* only a type Node or the platform declares counts: our own class named Writable is not one */
const isPlatformType = type =>
    (type.getSymbol() ?? type.aliasSymbol)
        ?.getDeclarations()
        ?.some(d => isPlatformFile(d.getSourceFile())) ?? false;

/** The type's own name and those of everything it extends (a Server is an EventEmitter). */
const lineageOf = (checker, type, seen = new Set()) => {
    const base = type.target ?? type;
    if (seen.has(base)) return seen;
    seen.add(base);
    if (type.isIntersection()) for (const t of type.types) lineageOf(checker, t, seen);
    else {
        if (isPlatformType(type)) for (const name of typeNames(type)) seen.add(name);
        if (base.isClassOrInterface())
            for (const parent of checker.getBaseTypes(base)) lineageOf(checker, parent, seen);
    }
    return seen;
};

/** The name a call is made by: `f()` and `x.f()`, not `x[f]()`. */
const calleeName = callee =>
    callee.type === 'Identifier'
        ? callee.name
        : callee.type === 'MemberExpression' && !callee.computed
          ? callee.property.name
          : null;

/** Whether a call's result is one of the kinds nobody needs (the lists above). */
const makeIsMutatorCall = (ts, checker, services, typeOf) => call => {
    const callee = call.callee;
    const name = calleeName(callee);
    if (name === null) return false;
    const declaration = checker.getResolvedSignature(
        services.esTreeNodeToTSNodeMap.get(call),
    )?.declaration;
    if (PLATFORM_FUNCTIONS.includes(name))
        return declaration !== undefined && isPlatformFile(declaration.getSourceFile());
    /* a method declared to return `this` hands back the receiver it was given */
    if (declaration?.type?.kind === ts.SyntaxKind.ThisType) return true;
    if (callee.type !== 'MemberExpression') return false;
    const receiver = checker.getApparentType(checker.getNonNullableType(typeOf(callee.object)));
    const names = lineageOf(checker, receiver);
    return MUTATORS.some(
        ([methods, receivers]) =>
            (Array.isArray(methods) ? methods.includes(name) : methods.test(name)) &&
            (receivers.some(r => names.has(r)) ||
                (receivers[0] === 'Array' && checker.isArrayType(receiver))),
    );
};

/**
 * The reason for a `void` is a comment that starts its own line and ends on the line above it:
 * a trailing comment belongs to the statement before, a blank line cuts it off.
 */
const hasReason = (sourceCode, node) => {
    const comment = sourceCode
        .getAllComments()
        .find(c => c.loc.end.line === node.loc.start.line - 1 && c.range[1] <= node.range[0]);
    if (!comment || comment.value.replace(/[\s*/]/gu, '') === '') return false;
    const line = sourceCode.lines[comment.loc.start.line - 1];
    return line.slice(0, comment.loc.start.column).trim() === '';
};

/** A `void` drops a call when it is of one, or of a choice between calls: `void (c ? f() : g())`. */
const dropsCall = node => {
    const inner = unwrap(node);
    if (inner.type === 'ConditionalExpression')
        return dropsCall(inner.consequent) || dropsCall(inner.alternate);
    if (inner.type === 'LogicalExpression') return dropsCall(inner.left) || dropsCall(inner.right);
    return inner.type === 'CallExpression';
};

const makeDropsNothing = (ts, checker) => {
    const nothing = NOTHING(ts);
    const dropsNothing = type =>
        type.flags & ts.TypeFlags.Any ||
        (type.isUnion() ? type.types : [type]).every(
            t =>
                t.flags & nothing ||
                /* `await Promise.all(tasks)` of tasks that answer nothing: an array of nothing */
                (checker.isArrayType(t) && checker.getTypeArguments(t).every(dropsNothing)) ||
                (checker.isTupleType(t) && checker.getTypeArguments(t).every(dropsNothing)),
        );
    return dropsNothing;
};

const makeNoIgnoredResult = ts => ({
    meta: {
        type: 'suggestion',
        schema: [],
        messages: {
            ignored:
                'This call returns a value that is dropped: use it, check it (guardSuccess, `if (!r.success) return r`, a switch on kind), or drop it on purpose with `void` and a comment on the line above saying why the result is safe to ignore. A pure call (trim, filter, slice, safeParse) does nothing as a statement (.claude/rules/code-quality.md).',
            voidBare:
                'A `void` drop needs a comment on the line above saying why the result is safe to ignore, as a catch does (#235 part 6; .claude/rules/code-quality.md).',
        },
    },
    create(context) {
        const { sourceCode } = context;
        const services = sourceCode.parserServices;
        if (!services?.program || !services.esTreeNodeToTSNodeMap)
            throw new Error(
                'mabel/no-ignored-result needs typed linting (parserOptions.projectService)',
            );
        const checker = services.program.getTypeChecker();
        const typeOf = node => checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));
        const isMutatorCall = makeIsMutatorCall(ts, checker, services, typeOf);
        const dropsNothing = makeDropsNothing(ts, checker);
        return {
            /* wherever it stands: a statement, an arrow's body, after `&&` */
            'UnaryExpression[operator="void"]'(node) {
                if (dropsCall(node.argument) && !hasReason(sourceCode, node))
                    context.report({ node, messageId: 'voidBare' });
            },
            ExpressionStatement(node) {
                if (node.expression.type === 'UnaryExpression') return;
                const expression = unwrap(node.expression);
                if (expression.type !== 'CallExpression') return;
                /* a promise left alone is no-floating-promises' to report; `await f()` is judged by what it yields */
                const awaited =
                    unwrap(node.expression) !== node.expression &&
                    node.expression.type === 'AwaitExpression';
                const type = awaited ? typeOf(node.expression) : typeOf(expression);
                if (dropsNothing(type)) return;
                /* nothing or a promise, however mixed (`void | Promise<void>`): no-floating-promises' */
                if (
                    !awaited &&
                    (type.isUnion() ? type.types : [type]).every(
                        t => t.flags & NOTHING(ts) || checker.getPropertyOfType(t, 'then'),
                    ) &&
                    (type.isUnion() ? type.types : [type]).some(t =>
                        checker.getPropertyOfType(t, 'then'),
                    )
                )
                    return;
                if (isMutatorCall(expression)) return;
                context.report({ node, messageId: 'ignored' });
            },
        };
    },
});

/**
 * A call that passes an array's length of arguments, in code the sandbox runs (SDKREACH-02). It
 * is the build's own check (`spreadProblems`, which refuses the same in a plugin's bundle), so the
 * spread-ok marker comment is read exactly as the build reads it.
 */
const noSpreadCall = {
    meta: {
        type: 'problem',
        schema: [],
        messages: { unbounded: '{{ problem }}' },
    },
    create(context) {
        return {
            Program() {
                const file = context.filename;
                for (const problem of spreadProblems(file, context.sourceCode.text)) {
                    /* each problem is `<file>:<line>: <what>` */
                    const rest = problem.slice(file.length + 1);
                    const line = Number(rest.slice(0, rest.indexOf(': ')));
                    context.report({
                        loc: { line, column: 0 },
                        messageId: 'unbounded',
                        data: { problem: rest.slice(rest.indexOf(': ') + 2) },
                    });
                }
            },
        };
    },
};

/** The pattern a destructured name stands in, from its innermost part out to the whole of it. */
const PATTERN_PARTS = new Set([
    'Property',
    'ObjectPattern',
    'ArrayPattern',
    'AssignmentPattern',
    'RestElement',
]);
const wholePattern = node => {
    let whole = node;
    while (PATTERN_PARTS.has(whole.parent.type)) whole = whole.parent;
    return whole;
};

/* `({ a } = b)` and `for ({ a } of b)` fill a name made elsewhere, which is reported there */
const fillsAnExistingName = pattern =>
    pattern.parent.type === 'AssignmentExpression' ||
    (['ForOfStatement', 'ForInStatement'].includes(pattern.parent.type) &&
        pattern.parent.left === pattern);

/**
 * The one-letter names ESLint's `id-length` lets through (#1440): `const { a } = b`, which its
 * `properties: 'never'` takes for a data field, and a constructor's `private a: string`. Names that
 * hold no value, a type's parameters (`(a: string) => void`, `<T>`), and a name imported as it is
 * (`import { z }`) are left alone on purpose.
 */
const shortName = {
    meta: {
        type: 'suggestion',
        schema: [
            {
                type: 'object',
                properties: { exceptions: { type: 'array', items: { type: 'string' } } },
                additionalProperties: false,
            },
        ],
        messages: {
            short: "Name '{{ name }}' for what it is: `const { s: seconds } = time`, `private seconds: number` (.claude/rules/code-quality.md).",
        },
    },
    create(context) {
        const exceptions = context.options[0]?.exceptions ?? [];
        const check = node => {
            if ([...node.name].length > 1 || exceptions.includes(node.name)) return;
            context.report({ node, messageId: 'short', data: { name: node.name } });
        };
        return {
            'ObjectPattern > Property[shorthand=true] > Identifier.value'(node) {
                if (!fillsAnExistingName(wholePattern(node))) check(node);
            },
            'TSParameterProperty > Identifier.parameter': check,
        };
    },
};

/**
 * `require('debug')`, `import('debug')` and their subpaths (`debug/src/browser`), in code a plugin's
 * bundle reaches (SDKREACH-04). `no-restricted-imports` covers only the static `import` forms, so
 * this is its other half; a computed specifier can't be read, and the build's walk catches what
 * such a line loads.
 */
const DEBUG_MODULE = /^debug(?:\/|$)/;
const noDebugModule = {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            debug: "A plugin's bundle runs where `debug` doesn't exist: log in the daemon or the web app, not in sdk code a plugin reaches (docs/specs/sdk-reach-lint.md).",
        },
    },
    create(context) {
        const check = (node, specifier) => {
            if (!specifier) return;
            const text =
                specifier.type === 'Literal' && typeof specifier.value === 'string'
                    ? specifier.value
                    : specifier.type === 'TemplateLiteral' &&
                        specifier.expressions.length === 0 &&
                        specifier.quasis.length === 1
                      ? specifier.quasis[0].value.cooked
                      : undefined;
            if (text !== undefined && DEBUG_MODULE.test(text))
                context.report({ node, messageId: 'debug' });
        };
        return {
            ImportExpression(node) {
                check(node, node.source);
            },
            CallExpression(node) {
                if (node.callee.type === 'Identifier' && node.callee.name === 'require')
                    check(node, node.arguments[0]);
            },
        };
    },
};

export default {
    meta: { name: 'eslint-plugin-mabel' },
    rules: {
        'no-manual-guard': noManualGuard,
        'catch-recovers': catchRecovers,
        'no-ignored-result': makeNoIgnoredResult(ts),
        'no-spread-call': noSpreadCall,
        'no-debug-module': noDebugModule,
        'short-name': shortName,
        'no-bare-min-max': noBareMinMax,
    },
};
