/**
 * GameSlate's own ESLint rules, the lint backing for `.claude/rules/code-quality.md` (guards,
 * catch blocks). Both start as capped warnings (`lint-caps.md`). Tested in
 * `tests/eslint-plugin-gameslate.test.ts`.
 */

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

export default {
    meta: { name: 'eslint-plugin-gameslate' },
    rules: { 'no-manual-guard': noManualGuard, 'catch-recovers': catchRecovers },
};
