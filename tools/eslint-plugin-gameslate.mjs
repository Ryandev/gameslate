/**
 * GameSlate's own ESLint rules, the lint backing for `.claude/rules/code-quality.md` (guards,
 * catch blocks). Both start as capped warnings (`lint-caps.md`). Tested in
 * `tests/eslint-plugin-gameslate.test.ts`.
 */

const isErrorThrow = node =>
    node.type === 'ThrowStatement' &&
    node.argument.type === 'NewExpression' &&
    node.argument.callee.type === 'Identifier' &&
    node.argument.callee.name === 'Error';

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

const catchRecovers = {
    meta: {
        type: 'suggestion',
        schema: [],
        messages: {
            silent: 'A catch either rethrows or says in a comment how it recovers: no empty or silent catch (.claude/rules/fail-loud.md, "Catch blocks").',
        },
    },
    create(context) {
        const { sourceCode } = context;
        const rethrows = [];
        return {
            CatchClause() {
                rethrows.push(false);
            },
            ThrowStatement() {
                if (rethrows.length > 0) rethrows[rethrows.length - 1] = true;
            },
            'CatchClause:exit'(node) {
                const threw = rethrows.pop();
                if (threw) return;
                if (sourceCode.getCommentsInside(node.body).length > 0) return;
                context.report({ node, messageId: 'silent' });
            },
        };
    },
};

export default {
    meta: { name: 'eslint-plugin-gameslate' },
    rules: { 'no-manual-guard': noManualGuard, 'catch-recovers': catchRecovers },
};
