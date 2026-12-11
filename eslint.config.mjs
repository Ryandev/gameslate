// ESLint flat config. Strategy (from Workspace3, see .claude/rules/eslint.md):
// new rules start as `warn`, each package's warning count is capped in `lint-caps.json`,
// caps only go down (`yarn lint:caps` fails if a count rises), and a rule is promoted to
// `error` once every package reaches zero.
import fs from 'node:fs';
import path from 'node:path';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

/* Game ids belong in the plugin repos (and tests): the core must stay game-agnostic. */
const GAME_ID_LITERAL =
    'Literal[value=/^(ship-of-harkinian|2ship2harkinian|perfect-dark|timesplitters-2|doom)$/]';

/* Each console's folder under platforms/ (common/ is what they share): a platform imports
 * common/, the generic sources and the sdk, never another platform (docs/platforms.md). */
const PLATFORMS_DIR = 'packages/sources/src/platforms';
const PLATFORM_FOLDERS = fs
    .readdirSync(new URL(PLATFORMS_DIR, import.meta.url), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name !== 'common')
    .map(entry => entry.name);
const CONSOLE_FOLDER = `(${PLATFORM_FOLDERS.join('|')})`;

/* Shared code reaches a console only through the Platform interface (docs/platforms.md): no
 * console's name outside its folder under platforms/ (drive, tooling that drives emulators, and
 * tests are exempt). Import and export paths may name one. A console's folder name is one of
 * its names; a new console adds its other names here. */
const CONSOLE_ALIASES = ['ps1', 'playstation', 'nintendo64'];
const CONSOLE_NAME = `/${[...PLATFORM_FOLDERS, ...CONSOLE_ALIASES].join('|')}/i`;
const CONSOLE_NAME_MESSAGE =
    'Shared code never names a console: loop over PLATFORMS and use the Platform interface (docs/platforms.md).';
const CONSOLE_NAME_RULES = [
    `Identifier[name=${CONSOLE_NAME}]`,
    `Literal[value=${CONSOLE_NAME}]:not(ImportDeclaration > Literal, ExportAllDeclaration > Literal, ExportNamedDeclaration > Literal)`,
    `TemplateElement[value.raw=${CONSOLE_NAME}]`,
].map(selector => ({ selector, message: CONSOLE_NAME_MESSAGE }));

const GAME_ID_RULE = {
    selector: GAME_ID_LITERAL,
    message:
        'Game ids belong in their plugin. Shared code must read behaviour from the pack, not branch on a game id (docs/architecture-v3.md).',
};

/* What a console's folder may not import: another console's folder, the package's barrels (they
 * re-export every console), or the PLATFORMS list (it holds every console); types stay allowed. */
const BARREL_MESSAGE =
    "A platform imports common/, the generic sources and the sdk, not the package's barrels, which carry every console (docs/platforms.md).";
function platformImportRules(own) {
    const others = PLATFORM_FOLDERS.filter(other => other !== own);
    return [
        ...others.map(other => ({
            regex: `(^|/)${other}/`,
            message: `A platform never imports another platform's folder: move what ${own} and ${other} share into platforms/common/ (docs/platforms.md).`,
        })),
        { regex: '^@gameslate/sources(/consoles)?$', message: BARREL_MESSAGE },
        { regex: '^(\\.\\./)+(index|consoles)\\.js$', message: BARREL_MESSAGE },
        {
            regex: '(^|/)platform\\.js$',
            importNames: ['PLATFORMS'],
            allowTypeImports: true,
            message: 'A platform never reaches the PLATFORMS list: it holds every console.',
        },
    ];
}
function dynamicImportRules(own) {
    const others = PLATFORM_FOLDERS.filter(other => other !== own).join('|');
    const message = `A platform never imports another platform's folder, dynamically or not (docs/platforms.md).`;
    return [
        { selector: `ImportExpression > Literal[value=/(^|\\/)(${others})\\//]`, message },
        {
            selector: `ImportExpression TemplateElement[value.raw=/(^|\\/)(${others})\\//]`,
            message,
        },
        {
            selector: 'ImportExpression > Literal[value=/^@gameslate\\/sources/]',
            message: BARREL_MESSAGE,
        },
    ];
}

/* Generic sources and common/ never reach into a console's folder or the list of them. */
const CONSOLE_FOLDER_IMPORT_RULES = [
    {
        regex: `(^|/)${CONSOLE_FOLDER}/`,
        message:
            'Generic code reaches a console only through the Platform interface; what two consoles share goes to platforms/common/ (docs/platforms.md).',
    },
    {
        regex: '(^|/)platform\\.js$',
        importNames: ['PLATFORMS'],
        allowTypeImports: true,
        message:
            'The PLATFORMS list is for the daemon: generic sources take a platform or an image.',
    },
];

/* drive splits the same way (docs/platforms.md step 4): `packages/drive/src/<console>/` drives
 * that console's emulators (its folder named as under platforms/), `common/` holds what they
 * share, and the commands in `src/*.ts` dispatch to them. A console's folder never imports another
 * console's or the commands; common/ imports no console, nor the consoles entry point. */
const DRIVE_DIR = 'packages/drive/src';
const DRIVE_COMMAND_FILES = fs
    .readdirSync(new URL(DRIVE_DIR, import.meta.url), { withFileTypes: true })
    .filter(entry => entry.isFile() && /^[^.]+\.ts$/.test(entry.name))
    .map(entry => entry.name.replace(/\.ts$/, ''));
const DRIVE_COMMANDS = {
    regex: `^(\\.\\./)+(${DRIVE_COMMAND_FILES.join('|')})\\.js$`,
    message:
        "drive's console folders and common/ don't import the commands (src/*.ts): they import common/.",
};
function driveConsoleImportRules(own) {
    return [
        ...PLATFORM_FOLDERS.filter(other => other !== own).map(other => ({
            regex: `^(\\.\\./)+${other}/`,
            message: `drive's ${own}/ never imports ${other}/: move what they share into drive's common/ (docs/platforms.md).`,
        })),
    ];
}
const DRIVE_COMMON_IMPORT_RULES = [
    {
        regex: `^(\\.\\./)+${CONSOLE_FOLDER}/`,
        message:
            "drive's common/ is for every console: it reaches one through PLATFORMS and the Platform interface, never a console's folder (docs/platforms.md).",
    },
    {
        regex: '^@gameslate/sources/consoles$',
        message:
            "drive's common/ is for every console: the consoles entry point carries each console's own modules (docs/platforms.md).",
    },
];

const CONSOLES_ENTRY_MESSAGE =
    'The daemon reaches a console only through PLATFORMS and the Platform interface; @gameslate/sources/consoles is for drive and tests (docs/platforms.md).';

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
        /* The daemon, the generic sources and common/ never name a console (docs/platforms.md).
         * The game-id selector is repeated because a rule's options replace, not merge. */
        files: [
            'packages/daemon/src/**',
            'packages/sources/src/*.ts',
            `${PLATFORMS_DIR}/common/**`,
        ],
        rules: { 'no-restricted-syntax': ['error', GAME_ID_RULE, ...CONSOLE_NAME_RULES] },
    },
    {
        files: ['packages/sources/src/*.ts', `${PLATFORMS_DIR}/common/**`],
        /* the entry points re-export the platform list and the consoles */
        ignores: ['packages/sources/src/consoles.ts', 'packages/sources/src/index.ts'],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                { patterns: CONSOLE_FOLDER_IMPORT_RULES },
            ],
        },
    },
    ...PLATFORM_FOLDERS.map(own => ({
        files: [`${PLATFORMS_DIR}/${own}/**`],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                { patterns: platformImportRules(own) },
            ],
            'no-restricted-syntax': ['error', GAME_ID_RULE, ...dynamicImportRules(own)],
        },
    })),
    /* tests may run the commands end to end (runDrive); the console rules hold for them too */
    ...[`${DRIVE_DIR}/common`, ...PLATFORM_FOLDERS.map(own => `${DRIVE_DIR}/${own}`)].flatMap(
        folder => {
            const own = path.basename(folder);
            const patterns =
                own === 'common' ? DRIVE_COMMON_IMPORT_RULES : driveConsoleImportRules(own);
            const imports = withCommands => [
                'error',
                { patterns: withCommands ? [...patterns, DRIVE_COMMANDS] : patterns },
            ];
            const syntax =
                own === 'common'
                    ? {}
                    : {
                          'no-restricted-syntax': [
                              'error',
                              GAME_ID_RULE,
                              ...dynamicImportRules(own),
                          ],
                      };
            return [
                {
                    files: [`${folder}/**`],
                    rules: { '@typescript-eslint/no-restricted-imports': imports(true), ...syntax },
                },
                {
                    files: [`${folder}/**/*.test.ts`],
                    rules: { '@typescript-eslint/no-restricted-imports': imports(false) },
                },
            ];
        },
    ),
    {
        /* Consoles reach the daemon only through PLATFORMS (docs/platforms.md); tests may build one. */
        files: ['packages/daemon/src/**'],
        ignores: ['**/*.test.ts'],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                {
                    paths: [
                        { name: '@gameslate/sources/consoles', message: CONSOLES_ENTRY_MESSAGE },
                    ],
                    patterns: [
                        {
                            regex: `(^|/)sources/src/(consoles\\.js$|platforms/${CONSOLE_FOLDER}/)`,
                            message: CONSOLES_ENTRY_MESSAGE,
                        },
                    ],
                },
            ],
        },
    },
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
        files: ['tools/**', 'scripts/**'],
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
