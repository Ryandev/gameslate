/**
 * GameSlate's own ESLint rules, the lint backing for `.claude/rules/code-quality.md` (guards,
 * catch blocks). Both start as capped warnings (`lint-caps.md`). Tested in
 * `tests/eslint-plugin-gameslate.test.ts`.
 */
import ts from 'typescript';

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
            manual: 'Write this guard as guard(condition, message) or guardNotNull(value, message) from @gameslate/sdk, not `if (...) throw new Error(...)` (.claude/rules/code-quality.md).',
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
 * Calls whose return nobody needs, by method name and the receiver's type name: they mutate their
 * receiver and return it, its size or a removed element. The list is short on purpose.
 */
const MUTATORS = {
    set: ['Map', 'WeakMap'],
    add: ['Set', 'WeakSet'],
    push: ['Array'],
    unshift: ['Array'],
    splice: ['Array'],
    sort: ['Array'],
    reverse: ['Array'],
    fill: ['Array'],
    /* a stream's `write` answers whether to wait for drain; nothing here waits */
    write: ['WriteStream', 'Socket', 'Writable', 'ServerResponse'],
    /* `mkdir` answers the first folder it made; a module namespace has no receiver type to match */
    mkdirSync: null,
    mkdir: null,
};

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

const makeNoIgnoredResult = ts => ({
    meta: {
        type: 'suggestion',
        schema: [],
        messages: {
            ignored:
                'This call returns a value that is dropped: use it, check it (guardSuccess, `if (!r.success) return r`, a switch on kind), or write `void` to drop it on purpose. A pure call (trim, filter, slice, safeParse) does nothing as a statement (.claude/rules/code-quality.md).',
        },
    },
    create(context) {
        const services = context.sourceCode.parserServices;
        if (!services?.program || !services.esTreeNodeToTSNodeMap)
            throw new Error(
                'gameslate/no-ignored-result needs typed linting (parserOptions.projectService)',
            );
        const checker = services.program.getTypeChecker();
        const typeOf = node => checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));
        const nothing = NOTHING(ts);
        const typeNames = type =>
            type.isIntersection()
                ? type.types.flatMap(typeNames)
                : [(type.getSymbol() ?? type.aliasSymbol)?.getName() ?? ''];
        const isMutatorCall = call => {
            const callee = call.callee;
            if (callee.type !== 'MemberExpression' || callee.computed) return false;
            if (!Object.hasOwn(MUTATORS, callee.property.name)) return false;
            const receivers = MUTATORS[callee.property.name];
            if (receivers === null) return true;
            const receiver = checker.getApparentType(typeOf(callee.object));
            return (
                typeNames(receiver).some(name => receivers.includes(name)) ||
                (receivers[0] === 'Array' && checker.isArrayType(receiver))
            );
        };
        const dropsNothing = type =>
            type.flags & ts.TypeFlags.Any ||
            (type.isUnion() ? type.types : [type]).every(t => t.flags & nothing);
        return {
            ExpressionStatement(node) {
                const expression = unwrap(node.expression);
                if (expression.type !== 'CallExpression') return;
                /* a promise left alone is no-floating-promises' to report; `await f()` is judged by what it yields */
                const awaited =
                    unwrap(node.expression) !== node.expression &&
                    node.expression.type === 'AwaitExpression';
                const type = awaited ? typeOf(node.expression) : typeOf(expression);
                if (dropsNothing(type)) return;
                if (!awaited && checker.getPropertyOfType(type, 'then')) return;
                if (isMutatorCall(expression)) return;
                context.report({ node, messageId: 'ignored' });
            },
        };
    },
});

export default {
    meta: { name: 'eslint-plugin-gameslate' },
    rules: {
        'no-manual-guard': noManualGuard,
        'catch-recovers': catchRecovers,
        'no-ignored-result': makeNoIgnoredResult(ts),
    },
};
