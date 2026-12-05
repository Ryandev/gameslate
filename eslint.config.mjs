// ESLint flat config. Strategy (from Workspace3, see .claude/rules/eslint.md):
// new rules start as `warn`, each package's warning count is capped in `lint-caps.json`,
// caps only go down (`yarn lint:caps` fails if a count rises), and a rule is promoted to
// `error` once every package reaches zero.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

/* Game ids may only appear inside games/<id>/ (and tests): shared code must stay game-agnostic. */
const GAME_ID_LITERAL =
    'Literal[value=/^(ship-of-harkinian|2ship2harkinian|perfect-dark|timesplitters-2|doom)$/]';

export default tseslint.config(
    {
        ignores: [
            '**/node_modules/**',
            '**/dist/**',
            '**/dist-types/**',
            '.harness/**',
            '.yarn/**',
            'tools/**/*.py',
            '**/*.d.ts',
            '**/*.d.mts',
            'packages/sdk/lib/**',
            'packages/sdk/template/**',
        ],
    },
    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    {
        languageOptions: {
            parserOptions: {
                /* vite.config.ts sits outside the web tsconfig (rootDir is src), so it gets the default project. */
                projectService: { allowDefaultProject: ['packages/web/vite.config.ts'] },
                tsconfigRootDir: import.meta.dirname,
            },
        },
        plugins: { 'react-hooks': reactHooks },
        rules: {
            ...reactHooks.configs.recommended.rules,
            /* Errors: correctness */
            'no-eval': 'error',
            'no-implied-eval': 'error',
            'no-new-func': 'error',
            '@typescript-eslint/no-floating-promises': 'error',
            '@typescript-eslint/no-misused-promises': 'error',
            '@typescript-eslint/consistent-type-imports': [
                'error',
                { fixStyle: 'separate-type-imports' },
            ],
            '@typescript-eslint/no-unused-vars': [
                'error',
                { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
            ],
            '@typescript-eslint/ban-ts-comment': [
                'error',
                { 'ts-ignore': 'allow-with-description' },
            ],
            /* Promoted from capped warnings once every area reached zero (lint-caps.md) */
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
            '@typescript-eslint/switch-exhaustiveness-check': 'error',
            'no-console': ['error', { allow: ['warn', 'error'] }],
            /* Warnings held by caps, trending to zero */
            complexity: ['warn', 15],
            'max-lines': ['warn', { max: 400, skipBlankLines: true, skipComments: true }],
            'max-lines-per-function': [
                'warn',
                { max: 80, skipBlankLines: true, skipComments: true },
            ],
            'max-depth': ['warn', 4],
            'max-params': ['warn', 4],
            'max-nested-callbacks': ['warn', 3],
            'no-restricted-syntax': [
                'warn',
                {
                    selector: GAME_ID_LITERAL,
                    message:
                        'Game ids belong in games/<id>/. Shared code must read behaviour from the pack, not branch on a game id (docs/architecture-v3.md).',
                },
            ],
        },
    },
    {
        /* The web app and sdk are clean of game ids: keep them that way (lint-caps.md). */
        files: ['packages/web/src/**', 'packages/sdk/src/**'],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector: GAME_ID_LITERAL,
                    message:
                        'Game ids belong in games/<id>/. Shared code must read behaviour from the pack, not branch on a game id (docs/architecture-v3.md).',
                },
            ],
        },
    },
    {
        /* Packs and tests may name their own game. */
        files: ['games/**', 'tests/**', '**/*.test.ts', '**/*.test.tsx', 'tools/**'],
        rules: { 'no-restricted-syntax': 'off' },
    },
    {
        /* Plugin code runs in the core's sandbox, which has no Node: read memory through
         * GameMemory, files through InputFile, bytes with Bytes (docs/plugin-architecture.md).
         * The exceptions are dev-machine tools: registry builders, test helpers, and the Python
         * renderer's hooks (Zelda ports) until that renderer is ported. */
        files: ['games/**/*.ts'],
        ignores: [
            'games/*/tools/build-*.ts',
            'games/zelda/tools/**',
            'games/ship-of-harkinian/tools/**',
            'games/perfect-dark/tools/**',
            'games/timesplitters-2/tools/**',
            'games/shared/tools/**',
            'games/*/fixtures/**',
            '**/*.test.ts',
        ],
        rules: {
            'no-restricted-globals': [
                'error',
                {
                    name: 'Buffer',
                    message: 'Plugins run without Node: use Bytes from @gameslate/sdk.',
                },
                { name: 'process', message: 'Plugins run without Node: no process access.' },
            ],
            'no-restricted-imports': [
                'error',
                {
                    patterns: [{ group: ['node:*'], message: 'Plugins run without Node.' }],
                },
            ],
            /* plugin code must decide identically natively and in QuickJS (tests compare them) */
            'no-restricted-properties': [
                'error',
                {
                    object: 'Math',
                    property: 'hypot',
                    message:
                        'Math.hypot differs between JS engines in the last digit; use Math.sqrt(dx * dx + dy * dy) (not **).',
                },
            ],
        },
    },
    {
        /* Pack build tools and the gameslate command are CLIs: stdout is their output. */
        files: [
            'games/*/tools/**',
            'packages/daemon/src/cli.ts',
            'packages/daemon/src/assets/extract-cli.ts',
            'packages/sdk/bin/**',
        ],
        rules: { 'no-console': 'off' },
    },
    {
        /* Pure data tables (stage lists, item names) ported from the builders: size is the data. */
        files: ['games/*/tools/data/**', 'games/*/data/**'],
        rules: { 'max-lines': 'off' },
    },
    {
        files: ['**/*.test.ts', '**/*.test.tsx', 'tests/**'],
        rules: {
            'max-lines': 'off',
            'max-lines-per-function': 'off',
            'max-nested-callbacks': 'off',
            '@typescript-eslint/consistent-type-assertions': 'off',
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
        },
    },
    {
        /* Repo CLIs report on stdout, and the UI checks pass browser callbacks to page.evaluate. */
        files: ['tools/**'],
        rules: { 'no-console': 'off' },
        languageOptions: {
            globals: {
                document: 'readonly',
                localStorage: 'readonly',
                window: 'readonly',
                Touch: 'readonly',
                TouchEvent: 'readonly',
            },
        },
    },
    {
        files: ['**/*.mjs', '**/*.js', '**/*.cjs'],
        ...tseslint.configs.disableTypeChecked,
        languageOptions: {
            /* Keep disableTypeChecked's parserOptions: setting languageOptions here replaces them. */
            ...tseslint.configs.disableTypeChecked.languageOptions,
            globals: {
                process: 'readonly',
                console: 'readonly',
                URL: 'readonly',
                fetch: 'readonly',
                setTimeout: 'readonly',
                clearTimeout: 'readonly',
                setInterval: 'readonly',
                clearInterval: 'readonly',
                Buffer: 'readonly',
                __dirname: 'readonly',
            },
        },
    },
);
