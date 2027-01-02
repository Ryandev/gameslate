/*
 * `mabel/no-bare-min-max`: `Math.min` or `Math.max` handed as it is to `reduce`, `reduceRight`, `map` or
 * `flatMap` (STRICT-02). Those call it with the index and the whole list after the value, so `Math.min`
 * gets more numbers than were meant and the answer is NaN: Metroid Prime 2's. Write the arrow that says
 * which values it takes, `(all, one) => Math.min(all, one)`, or spread the list into one call.
 */
const CALLED_WITH_MORE = new Set(['reduce', 'reduceRight', 'map', 'flatMap']);
const BARE = new Set(['min', 'max']);

const isMathMinMax = node =>
    node?.type === 'MemberExpression' &&
    !node.computed &&
    node.object.type === 'Identifier' &&
    node.object.name === 'Math' &&
    node.property.type === 'Identifier' &&
    BARE.has(node.property.name);

const isCalledWithMore = callee =>
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.type === 'Identifier' &&
    CALLED_WITH_MORE.has(callee.property.name);

export const noBareMinMax = {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            bare: '`Math.{{name}}` given as it is to `{{method}}` also gets the index and the list, so the answer is NaN: write an arrow that names the two values it takes (docs/specs/strict-typescript.md, STRICT-02).',
        },
    },
    create(context) {
        return {
            CallExpression(node) {
                const [callback] = node.arguments;
                if (!isCalledWithMore(node.callee) || !isMathMinMax(callback)) return;
                context.report({
                    node: callback,
                    messageId: 'bare',
                    data: { name: callback.property.name, method: node.callee.property.name },
                });
            },
        };
    },
};
