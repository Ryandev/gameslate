import type { ESLint, Rule } from 'eslint';

declare const plugin: ESLint.Plugin & {
    rules: Record<'no-manual-guard' | 'catch-recovers', Rule.RuleModule>;
};
export default plugin;
