// ESLint flat config. Strategy (from Workspace3, see .claude/rules/eslint.md):
// new rules start as `warn`, each package's warning count is capped in `lint-caps.json`,
// caps only go down (`yarn lint:caps` fails if a count rises), and a rule is promoted to
// `error` once every package reaches zero.
import fs from 'node:fs';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

/* Game ids belong in the plugin repos (and tests): the core must stay game-agnostic. */
const GAME_ID_LITERAL =
    'Literal[value=/^(ship-of-harkinian|2ship2harkinian|perfect-dark|timesplitters-2|doom)$/]';

/* Shared code reaches a console only through the Platform interface (docs/platforms.md): no
 * console's name outside packages/sources/src/platforms/ (drive, tooling that drives emulators,
 * is exempt). Import and export paths into platforms/ may name one. */
const CONSOLE_NAME = '/n64|psx/i';
const CONSOLE_NAME_MESSAGE =
    'Shared code never names a console: loop over PLATFORMS and use the Platform interface (docs/platforms.md).';
const CONSOLE_NAME_RULES = [
    `Identifier[name=${CONSOLE_NAME}]`,
    `Literal[value=${CONSOLE_NAME}]:not(ImportDeclaration > Literal, ExportAllDeclaration > Literal, ExportNamedDeclaration > Literal)`,
    `TemplateElement[value.raw=${CONSOLE_NAME}]`,
].map(selector => ({ selector, message: CONSOLE_NAME_MESSAGE }));

/* Each console's folder under platforms/ (common/ is what they share): a platform imports
 * common/, the generic sources and the sdk, never another platform (docs/platforms.md). */
const PLATFORMS_DIR = 'packages/sources/src/platforms';
const PLATFORM_FOLDERS = fs
    .readdirSync(new URL(PLATFORMS_DIR, import.meta.url), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name !== 'common')
    .map(entry => entry.name);

const DRIVE_ONLY_FROM_CLI =
    "The daemon reaches @gameslate/drive only from cli.ts's `drive` subcommand (architecture.md).";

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
                        'Game ids belong in their plugin. Shared code must read behaviour from the pack, not branch on a game id (docs/architecture-v3.md).',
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
                        'Game ids belong in their plugin. Shared code must read behaviour from the pack, not branch on a game id (docs/architecture-v3.md).',
                },
            ],
        },
    },
    {
        /* The daemon and the generic sources never name a console (docs/platforms.md). The
         * game-id selector is repeated because a rule's options replace, not merge. */
        files: ['packages/daemon/src/**', 'packages/sources/src/*.ts'],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector: GAME_ID_LITERAL,
                    message:
                        'Game ids belong in their plugin. Shared code must read behaviour from the pack, not branch on a game id (docs/architecture-v3.md).',
                },
                ...CONSOLE_NAME_RULES,
            ],
        },
    },
    ...PLATFORM_FOLDERS.map(own => ({
        files: [`${PLATFORMS_DIR}/${own}/**`],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: PLATFORM_FOLDERS.filter(other => other !== own).map(other => ({
                        regex: `(^|/)${other}/`,
                        message: `A platform never imports another platform's folder: move what ${own} and ${other} share into platforms/common/ (docs/platforms.md).`,
                    })),
                },
            ],
        },
    })),
    {
        /* Emulator driving is a developer tool: only the CLI's `drive` subcommand reaches it, never
         * the server (architecture.md). */
        files: ['packages/daemon/src/**'],
        ignores: ['packages/daemon/src/cli.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: [{ name: '@gameslate/drive', message: DRIVE_ONLY_FROM_CLI }],
                    patterns: [{ group: ['**/drive/src/**'], message: DRIVE_ONLY_FROM_CLI }],
                },
            ],
        },
    },
    {
        /* Tests may name a game. */
        files: ['tests/**', '**/*.test.ts', '**/*.test.tsx', 'tools/**'],
        rules: { 'no-restricted-syntax': 'off' },
    },
    {
        /* The gameslate commands are CLIs: stdout is their output. */
        files: [
            'packages/daemon/src/cli.ts',
            'packages/daemon/src/assets/extract-cli.ts',
            'packages/sdk/bin/**',
        ],
        rules: { 'no-console': 'off' },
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
