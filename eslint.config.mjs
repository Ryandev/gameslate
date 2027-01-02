// ESLint flat config. Strategy (from Workspace3, see .claude/rules/eslint.md):
// new rules start as `warn`, each package's warning count is capped in `lint-caps.json`,
// caps only go down (`yarn lint:caps` fails if a count rises), and a rule is promoted to
// `error` once every package reaches zero.
import fs from 'node:fs';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import { createNodeResolver, importX } from 'eslint-plugin-import-x';
import vitest from '@vitest/eslint-plugin';
import mabel from './tools/eslint-plugin-mabel.mjs';
import { DEBUG_SCOPE, SPREAD_SCOPE } from './tools/sdk-reach-scope.mjs';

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
const CONSOLE_ALIASES = ['ps1', 'playstation', 'nintendo64', 'xbox', 'supernintendo'];
const CONSOLE_NAME = `/${[...PLATFORM_FOLDERS, ...CONSOLE_ALIASES].join('|')}/i`;
const CONSOLE_NAME_MESSAGE =
    'Shared code never names a console: loop over PLATFORMS and use the Platform interface (docs/platforms.md).';
const CONSOLE_NAME_RULES = [
    `Identifier[name=${CONSOLE_NAME}]`,
    `Literal[value=${CONSOLE_NAME}]:not(ImportDeclaration > Literal, ExportAllDeclaration > Literal, ExportNamedDeclaration > Literal)`,
    `TemplateElement[value.raw=${CONSOLE_NAME}]`,
].map(selector => ({ selector, message: CONSOLE_NAME_MESSAGE }));

/* The OS layer (docs/os.md): each operating system's own code sits in its folder under os/, behind
 * the `Os` interface (os/os.ts). Nothing else names an OS's folder (the daemon asks currentOs()),
 * an OS's folder never imports another's, and only os/linux/ names /proc. */
const OS_DIR = 'packages/sources/src/os';
const OS_FOLDERS = fs
    .readdirSync(new URL(OS_DIR, import.meta.url), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name);
const OS_FOLDER_GLOBS = OS_FOLDERS.map(folder => `**/os/${folder}/**`);
const OS_FOLDER_MESSAGE =
    "An operating system's folder under os/ is reached only through the Os interface (os/os.ts, currentOs()): never import it (docs/os.md).";
const OS_FOLDER_IMPORT = { group: OS_FOLDER_GLOBS, message: OS_FOLDER_MESSAGE };
function otherOsImportPatterns(own) {
    const message = `An OS's folder never imports another OS's folder: move what ${own} and the other share behind the Os interface or into a shared module (docs/os.md).`;
    return [
        {
            regex: `(^|/)(${OS_FOLDERS.filter(other => other !== own).join('|')})/`,
            message,
        },
        { regex: '^@mabelguide/sources(/consoles)?$', message: BARREL_MESSAGE_OS },
        { regex: '^(\\.\\./)+(index|consoles)\\.js$', message: BARREL_MESSAGE_OS },
    ];
}
const BARREL_MESSAGE_OS =
    "An OS's folder imports the generic sources and the sdk, not the package's barrels (docs/os.md).";
function otherOsDynamicImportRules(own) {
    const others = OS_FOLDERS.filter(other => other !== own).join('|');
    const message = `An OS's folder never imports another OS's folder, dynamically or not (docs/os.md).`;
    return [
        { selector: `ImportExpression > Literal[value=/(^|\\/)(${others})\\//]`, message },
        {
            selector: `ImportExpression > Literal[value=/(^|\\/)os\\//]`,
            message: OS_FOLDER_MESSAGE,
        },
    ];
}
/* a dynamic import of an OS's folder is as refused as a static one, from outside os/ */
const OS_DYNAMIC_IMPORT_RULES = [
    `ImportExpression > Literal[value=/(^|\\/)os\\/(${OS_FOLDERS.join('|')})\\//]`,
    `ImportExpression TemplateElement[value.raw=/(^|\\/)os\\/(${OS_FOLDERS.join('|')})\\//]`,
].map(selector => ({ selector, message: OS_FOLDER_MESSAGE }));
const PROC_MESSAGE =
    'Only os/linux/ names /proc: ask the Os interface (os/os.ts, processesOf(currentOs())) (docs/os.md).';
const PROC_RULES = ['Literal[value=/\\/proc\\//]', 'TemplateElement[value.raw=/\\/proc\\//]'].map(
    selector => ({ selector, message: PROC_MESSAGE }),
);
/* The daemon names no operating system: what differs per OS is a member of Os. Files below still
 * branch on process.platform (the follow-ups in docs/os.md); only this list may, it only shrinks
 * (tests/os-lint.test.ts fails for a file that no longer needs its place), and a new file never
 * joins it. */
/* Every http and https server the daemon makes comes from request-limits.ts, with the slow-client
 * limits (NETWORK-18); the testing/ fakes may make their own. `net.createServer` is the listeners'
 * front and the IPC's, not a request server. */
const SERVER_DOORS = [
    'packages/daemon/src/network/request-limits.ts',
    'packages/daemon/src/testing/**',
];
const SERVER_MESSAGE =
    'Make http and https servers with makeHttpServer / makeHttpsServer (network/request-limits.ts): they carry the slow-client limits (NETWORK-18, docs/specs/network-access.md).';
const SERVER_RULES = [
    "CallExpression[callee.property.name='createServer']:not([callee.object.name='net'])",
    "CallExpression[callee.name='createServer']",
    "NewExpression[callee.object.name=/^https?$/][callee.property.name='Server']",
    "ImportDeclaration[source.value=/^(node:)?https?$/][importKind!='type'] > ImportSpecifier[importKind!='type'][imported.name=/^(createServer|Server)$/]",
].map(selector => ({ selector, message: SERVER_MESSAGE }));
const OS_NAME_DEBT = ['packages/daemon/src/game-folders/game-folders.ts'];
const OS_NAME_MESSAGE =
    'The daemon never names an operating system: add what differs to the Os interface and ask currentOs() (docs/os.md).';
const OS_NAME_RULES = [
    "MemberExpression[object.name='process'][property.name='platform']",
    'Literal[value=/^(win32|darwin|linux|windows)$/]',
].map(selector => ({ selector, message: OS_NAME_MESSAGE }));

/* The AI key has one door, ai-settings.ts (SETTINGS-24, docs/architecture.md "The AI key"): no
 * other web file reads `apiKey` or the settings' storage entry, so every request carrying the key
 * goes through the destination check there. */
const AI_KEY_DOOR = 'packages/web/src/ai/ai-settings.ts';
const AI_KEY_MESSAGE =
    'The AI key is read only in ai-settings.ts, the one door that checks where it goes: use its functions (keyedHeaders, keyFieldValue, withApiKey, loadLlmSettings).';
const AI_KEY_RULES = [
    "Identifier[name='apiKey']",
    "Literal[value='apiKey']",
    "Literal[value='mabel.llmSettings']",
].map(selector => ({ selector, message: AI_KEY_MESSAGE }));
/* Text from plugins, the registry and the AI is rendered as text, never HTML (SETTINGS-30): no
 * file is allowed one yet; one that must would be listed in an `ignores` here, with why. */
const HTML_SINK_MESSAGE =
    'Text from plugins, the registry or the AI is rendered as text, never as HTML (docs/architecture.md, SETTINGS-30).';
const HTML_SINK_RULES = [
    "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    'MemberExpression[property.name=/^(innerHTML|outerHTML)$/]',
    "CallExpression[callee.property.name='insertAdjacentHTML']",
].map(selector => ({ selector, message: HTML_SINK_MESSAGE }));

/* The app opens on browsers back to Safari 15.4 (docs/specs/browser-check.md). What came later throws
 * there unless packages/web/src/polyfills.ts fills it: fill it there, then take it off this list. */
const NEW_BROWSER_CALLS = {
    URL: 'parse',
    Object: 'groupBy',
    Map: 'groupBy',
    Promise: 'withResolvers|try',
    AbortSignal: 'any',
    Array: 'fromAsync',
    RegExp: 'escape',
};
const OLD_BROWSER_RULES = Object.entries(NEW_BROWSER_CALLS).map(([object, names]) => ({
    selector: `MemberExpression[object.name='${object}'][property.name=/^(${names})$/]`,
    message:
        'Safari 15.4 lacks this, and the app opens there: fill it in packages/web/src/polyfills.ts first (BROWSER-09).',
}));

/* A sign typed in a button stands where its font puts it: the header's "+" was 4 px low (SHELL-82) */
const TYPED_SIGN_RULE = {
    selector:
        "JSXElement[openingElement.name.name='button'] > JSXText[value=/^\\s*[+\u2212\u00d7\u2715\u2716\u2713\u2039\u203a\u2190-\u2193\u25b4\u25b8\u25be\u25c2\u22ee\u22ef]\\s*$/]",
    message:
        'Draw the sign with an icon from packages/web/src/icons.tsx: a typed one is not in the middle of its button (SHELL-82).',
};

const GAME_ID_RULE = {
    selector: GAME_ID_LITERAL,
    message:
        'Game ids belong in their plugin. Shared code must read behaviour from the pack, not branch on a game id (docs/architecture-v3.md).',
};

/* What a console's folder may not import: another console's folder, the package's barrels (they
 * re-export every console), or the PLATFORMS list (it holds every console); types stay allowed. */
const BARREL_MESSAGE =
    "A platform imports common/, the generic sources and the sdk, not the package's barrels, which carry every console (docs/platforms.md).";
function otherPlatformImportRules(own) {
    return PLATFORM_FOLDERS.filter(other => other !== own).map(other => ({
        regex: `(^|/)${other}/`,
        message: `A platform never imports another platform's folder: move what ${own} and ${other} share into platforms/common/ (docs/platforms.md).`,
    }));
}
function platformImportRules(own) {
    return [
        ...otherPlatformImportRules(own),
        { regex: '^@mabelguide/sources(/consoles)?$', message: BARREL_MESSAGE },
        { regex: '^(\\.\\./)+(index|consoles)\\.js$', message: BARREL_MESSAGE },
        {
            regex: '(^|/)platform\\.js$',
            importNames: ['PLATFORMS'],
            allowTypeImports: true,
            message: 'A platform never reaches the PLATFORMS list: it holds every console.',
        },
    ];
}
function crossPlatformDynamicImportRules(own) {
    const others = PLATFORM_FOLDERS.filter(other => other !== own).join('|');
    const message = `A platform never imports another platform's folder, dynamically or not (docs/platforms.md).`;
    return [
        { selector: `ImportExpression > Literal[value=/(^|\\/)(${others})\\//]`, message },
        {
            selector: `ImportExpression TemplateElement[value.raw=/(^|\\/)(${others})\\//]`,
            message,
        },
    ];
}
function dynamicImportRules(own) {
    return [
        ...crossPlatformDynamicImportRules(own),
        {
            selector: 'ImportExpression > Literal[value=/^@mabelguide\\/sources/]',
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
 * share, and the commands in `src/*.ts` dispatch to them. A console's folder imports only its own
 * console's sources (`@mabelguide/sources/consoles/<id>`), never another console's folder or
 * sources, nor the commands; common/ imports no console and no console's sources. */
const DRIVE_DIR = 'packages/drive/src';
const DRIVE_COMMAND_FILES = fs
    .readdirSync(new URL(DRIVE_DIR, import.meta.url), { withFileTypes: true })
    .filter(entry => entry.isFile() && /^[^.]+\.ts$/.test(entry.name))
    .map(entry => entry.name.replace(/\.ts$/, ''));
const DRIVE_COMMANDS_PATH = `^((\\.\\./)+(${DRIVE_COMMAND_FILES.join('|')})\\.js|@mabelguide/drive)$`;
const DRIVE_COMMANDS_MESSAGE =
    "drive's console folders and common/ don't import the commands (src/*.ts, @mabelguide/drive): they import common/.";
const CONSOLES_SUBPATH = '@mabelguide/sources/consoles';

/** The import paths drive's `own` folder (a console's, or common/) may not name, as regexes. */
function driveForbiddenPaths(own) {
    if (own === 'common')
        return [
            {
                regex: `^(\\.\\./)+${CONSOLE_FOLDER}/`,
                message:
                    "drive's common/ is for every console: it reaches one through PLATFORMS and the Platform interface, never a console's folder (docs/platforms.md).",
            },
            {
                regex: `^${CONSOLES_SUBPATH}(/|$)`,
                message:
                    "drive's common/ is for every console: a console's sources are for its own folder (docs/platforms.md).",
            },
        ];
    const others = PLATFORM_FOLDERS.filter(other => other !== own).join('|');
    return [
        {
            regex: `^(\\.\\./)+(${others})/`,
            message: `drive's ${own}/ never imports another console's folder: move what they share into drive's common/ (docs/platforms.md).`,
        },
        {
            regex: `^${CONSOLES_SUBPATH}(/(${others}))?$`,
            message: `drive's ${own}/ imports only its own console's sources, ${CONSOLES_SUBPATH}/${own} (docs/platforms.md).`,
        },
    ];
}
/** The same paths as dynamic `import()`s, which the import rules don't see. */
function driveDynamicImportRules(paths) {
    return paths.flatMap(({ regex, message }) => [
        {
            selector: `ImportExpression > Literal[value=/${regex.replaceAll('/', '\\/')}/]`,
            message,
        },
        {
            selector: `ImportExpression > TemplateLiteral > TemplateElement:first-child[value.raw=/${regex.replaceAll('/', '\\/')}/]`,
            message,
        },
    ]);
}
const DRIVE_COMMANDS_RULE = { regex: DRIVE_COMMANDS_PATH, message: DRIVE_COMMANDS_MESSAGE };
/** drive's lint blocks for `own`: tests may run the commands end to end (runDrive), and every
 * other rule holds for them too, dynamic imports included (re-enabled after the test override). */
function driveBlocks(own) {
    const folder = `${DRIVE_DIR}/${own}`;
    const paths = driveForbiddenPaths(own);
    const named = own === 'common' ? [GAME_ID_RULE, ...CONSOLE_NAME_RULES] : [GAME_ID_RULE];
    return {
        source: [
            {
                files: [`${folder}/**`],
                rules: {
                    '@typescript-eslint/no-restricted-imports': [
                        'error',
                        { patterns: [...paths, DRIVE_COMMANDS_RULE] },
                    ],
                    'no-restricted-syntax': [
                        'error',
                        ...named,
                        ...driveDynamicImportRules([...paths, DRIVE_COMMANDS_RULE]),
                    ],
                },
            },
            {
                files: [`${folder}/**/*.test.ts`],
                rules: {
                    '@typescript-eslint/no-restricted-imports': ['error', { patterns: paths }],
                },
            },
        ],
        tests: {
            files: [`${folder}/**/*.test.ts`],
            rules: { 'no-restricted-syntax': ['error', ...driveDynamicImportRules(paths)] },
        },
    };
}
const DRIVE_BLOCKS = ['common', ...PLATFORM_FOLDERS].map(driveBlocks);

const CONSOLES_ENTRY_MESSAGE =
    'The daemon reaches a console only through PLATFORMS and the Platform interface; @mabelguide/sources/consoles is for drive and tests (docs/platforms.md).';

const DRIVE_ONLY_FROM_CLI =
    "drive is a file of its own (dist/mabel-drive.mjs) that only the CLI's `drive` subcommand loads; the daemon reaches @mabelguide/drive nowhere else (architecture.md).";

/* #1440: names of two letters or more; coordinates and an unused value keep their one. A data field of an
 * outside format is not ours to name. */
const SHORT_NAMES = ['x', 'y', 'z', '_'];
const NAME_LENGTH = { min: 2, properties: 'never', exceptions: SHORT_NAMES };

export default tseslint.config(
    {
        ignores: [
            '**/node_modules/**',
            '**/dist/**',
            '**/dist-types/**',
            '**/dist-demo/**',
            '.harness/**',
            '.yarn/**',
            'tools/**/*.py',
            '**/*.d.ts',
            '**/*.d.mts',
            'packages/sdk/lib/**',
            'packages/sdk/template/**',
            /* generated by tools/build-print-address.mjs; its source is linted */
            'deploy/linux/print-address.mjs',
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
        plugins: { 'react-hooks': reactHooks, mabel },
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
            /* each counted apart in lint-caps.json (#1440) */
            'no-nested-ternary': 'warn',
            'id-length': ['warn', NAME_LENGTH],
            /* the two kinds of name id-length lets through; a type's own parameter names and imports are left */
            'mabel/short-name': ['warn', { exceptions: SHORT_NAMES }],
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
        /* What a plugin's bundle reaches in the sdk gets no `debug` (the sandbox has none: DEMO-20,
         * tests/node-free.test.ts) and no spread of a call's arguments (the sandbox refuses past
         * 65535: packages/sdk/src/host/spread-limit.test.ts). Both failed only in CI until
         * SDKREACH-01 to 03; tools/sdk-reach-scope.mjs is the scope, tested against the import walk. */
        ...SPREAD_SCOPE,
        plugins: { mabel },
        rules: { 'mabel/no-spread-call': 'error' },
    },
    ...DEBUG_SCOPE.map(scope => ({
        ...scope,
        plugins: { mabel },
        rules: {
            'mabel/no-debug-module': 'error',
            'no-restricted-imports': [
                'error',
                {
                    /* `debug/src/browser` and the like: the package's own files, not its name only */
                    patterns: [
                        {
                            group: ['debug/*'],
                            message:
                                "A plugin's bundle runs where `debug` doesn't exist (docs/specs/sdk-reach-lint.md).",
                        },
                    ],
                    paths: [
                        {
                            name: 'debug',
                            message:
                                "A plugin's bundle runs where `debug` doesn't exist: log in the daemon or the web app, not in sdk code a plugin reaches (docs/specs/sdk-reach-lint.md).",
                        },
                    ],
                },
            ],
        },
    })),
    {
        /* How code reads (.claude/rules/code-quality.md): named guards, and catches that say what
         * they do. Errors everywhere: every package is at zero (lint-caps.md). */
        files: ['packages/*/src/**/*.{ts,tsx}'],
        ignores: ['**/*.test.ts', '**/*.test.tsx'],
        plugins: { mabel },
        rules: {
            'mabel/no-manual-guard': 'error',
            'mabel/catch-recovers': 'error',
        },
    },
    {
        /* A dropped result (#235 part 6): needs type information, so only the typed .ts files.
         * A capped warning until every area is at zero (lint-caps.md). */
        files: ['**/*.ts', '**/*.tsx'],
        ignores: ['**/*.test.ts', '**/*.test.tsx', 'tests/**', 'packages/sdk/template/**'],
        plugins: { mabel },
        rules: { 'mabel/no-ignored-result': 'warn' },
    },
    {
        /* Circular imports (#227): they matter across the sdk -> sources -> daemon/web layers and
         * complement the layer restrictions below. A capped warning until every area is at zero
         * (lint-caps.md). */
        files: ['packages/*/src/**/*.{ts,tsx}'],
        ignores: ['**/*.test.ts', '**/*.test.tsx'],
        plugins: { 'import-x': importX },
        settings: {
            /* The rule parses only files with these extensions (default: .js). */
            'import-x/extensions': ['.ts', '.tsx', '.js', '.mjs'],
            /* The sources write `./x.js` for `x.ts`; without the alias nothing resolves and the
             * rule sees no import at all. */
            'import-x/resolver-next': [
                createNodeResolver({
                    extensions: ['.ts', '.tsx', '.js', '.mjs'],
                    extensionAlias: { '.js': ['.ts', '.tsx', '.js'] },
                }),
            ],
        },
        rules: { 'import-x/no-cycle': 'warn' },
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
        /* The web app: one door for the AI key, and no HTML from text. The game-id selector is
         * repeated because a rule's options replace, not merge. */
        files: ['packages/web/src/**'],
        ignores: [AI_KEY_DOOR],
        rules: {
            'no-restricted-syntax': [
                'error',
                GAME_ID_RULE,
                ...AI_KEY_RULES,
                ...HTML_SINK_RULES,
                ...OLD_BROWSER_RULES,
                TYPED_SIGN_RULE,
            ],
        },
    },
    {
        files: [AI_KEY_DOOR],
        rules: {
            'no-restricted-syntax': [
                'error',
                GAME_ID_RULE,
                ...HTML_SINK_RULES,
                ...OLD_BROWSER_RULES,
                TYPED_SIGN_RULE,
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
        rules: {
            'no-restricted-syntax': [
                'error',
                GAME_ID_RULE,
                ...CONSOLE_NAME_RULES,
                ...PROC_RULES,
                ...OS_DYNAMIC_IMPORT_RULES,
            ],
        },
    },
    {
        /* ...nor an operating system, but for the files still to move (OS_NAME_DEBT) */
        files: ['packages/daemon/src/**'],
        ignores: ['**/*.test.ts', ...OS_NAME_DEBT, ...SERVER_DOORS],
        rules: {
            'no-restricted-syntax': [
                'error',
                GAME_ID_RULE,
                ...CONSOLE_NAME_RULES,
                ...PROC_RULES,
                ...OS_DYNAMIC_IMPORT_RULES,
                ...OS_NAME_RULES,
                ...SERVER_RULES,
            ],
        },
    },
    {
        /* ...and the one door that makes the servers, and the fakes, may name the Node calls */
        files: SERVER_DOORS,
        rules: {
            'no-restricted-syntax': [
                'error',
                GAME_ID_RULE,
                ...CONSOLE_NAME_RULES,
                ...PROC_RULES,
                ...OS_DYNAMIC_IMPORT_RULES,
                ...OS_NAME_RULES,
            ],
        },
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
    /* a console's entry point (`@mabelguide/sources/consoles/<id>`) carries only that console */
    ...PLATFORM_FOLDERS.map(own => ({
        files: [`packages/sources/src/consoles/${own}.ts`],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                { patterns: otherPlatformImportRules(own) },
            ],
        },
    })),
    ...PLATFORM_FOLDERS.map(own => ({
        files: [`${PLATFORMS_DIR}/${own}/**`],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                { patterns: platformImportRules(own) },
            ],
            'no-restricted-syntax': [
                'error',
                GAME_ID_RULE,
                ...PROC_RULES,
                ...OS_DYNAMIC_IMPORT_RULES,
                ...dynamicImportRules(own),
            ],
        },
    })),
    ...DRIVE_BLOCKS.flatMap(blocks => blocks.source),
    {
        /* Consoles reach the daemon only through PLATFORMS (docs/platforms.md); tests may build one. */
        files: ['packages/daemon/src/**'],
        ignores: ['**/*.test.ts'],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                {
                    patterns: [
                        { regex: `^${CONSOLES_SUBPATH}(/|$)`, message: CONSOLES_ENTRY_MESSAGE },
                        {
                            regex: `(^|/)sources/src/(consoles(\\.js$|/)|platforms/${CONSOLE_FOLDER}/)`,
                            message: CONSOLES_ENTRY_MESSAGE,
                        },
                    ],
                },
            ],
        },
    },
    {
        /* Nothing outside os/ imports an operating system's folder (docs/os.md): the barrel
         * re-exports the Windows readers the daemon binds directly until they sit behind Os. */
        files: ['packages/daemon/src/**', 'packages/sources/src/**', 'packages/drive/src/**'],
        ignores: ['**/*.test.ts', `${OS_DIR}/**`, 'packages/sources/src/index.ts'],
        rules: { 'no-restricted-imports': ['error', { patterns: [OS_FOLDER_IMPORT] }] },
    },
    ...OS_FOLDERS.map(own => ({
        files: [`${OS_DIR}/${own}/**`],
        ignores: ['**/*.test.ts'],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                { patterns: [...otherOsImportPatterns(own), ...CONSOLE_FOLDER_IMPORT_RULES] },
            ],
            'no-restricted-syntax': [
                'error',
                GAME_ID_RULE,
                ...CONSOLE_NAME_RULES,
                ...otherOsDynamicImportRules(own),
                ...(own === 'linux' ? [] : PROC_RULES),
            ],
        },
    })),
    {
        /* os.ts and current.ts: the interface and its picker know no console either */
        files: [`${OS_DIR}/*.ts`],
        ignores: ['**/*.test.ts'],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                { patterns: CONSOLE_FOLDER_IMPORT_RULES },
            ],
            'no-restricted-syntax': ['error', GAME_ID_RULE, ...CONSOLE_NAME_RULES, ...PROC_RULES],
        },
    },
    {
        /* Emulator driving is a developer tool, a file of its own loaded only for `drive`: only the
         * CLI's `drive` subcommand reaches it, never the server (architecture.md). */
        files: ['packages/daemon/src/**'],
        ignores: ['packages/daemon/src/cli/cli.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: [{ name: '@mabelguide/drive', message: DRIVE_ONLY_FROM_CLI }],
                    patterns: [
                        { group: ['**/drive/src/**'], message: DRIVE_ONLY_FROM_CLI },
                        OS_FOLDER_IMPORT,
                    ],
                },
            ],
        },
    },
    {
        /* Durations, deadlines and budgets keep time on the monotonic clock: WSL steps the wall
         * clock about 3.6 s every 36 s, and a Date.now budget ran out after 63 ms (NETCMD-07,
         * 2026-12-17). clock.ts is the one door to the wall clock, for a time of day. An error from
         * the start: no file broke it when it came in (lint-caps.md). */
        files: ['packages/sources/src/**', 'packages/daemon/src/**', 'packages/drive/src/**'],
        ignores: ['**/*.test.ts', 'packages/sources/src/clock.ts'],
        rules: {
            'no-restricted-properties': [
                'error',
                {
                    object: 'Date',
                    property: 'now',
                    message:
                        "Time a duration, deadline or budget with monotonicMs or deadlineIn; a time of day (a timestamp shown or stored) with wallClockMs (@mabelguide/sources' clock.ts).",
                },
            ],
        },
    },
    {
        /* Tests may name a game. */
        files: ['tests/**', '**/*.test.ts', '**/*.test.tsx', 'tools/**'],
        rules: { 'no-restricted-syntax': 'off' },
    },
    /* ...but a drive test still never reaches another console dynamically */
    ...DRIVE_BLOCKS.map(blocks => blocks.tests),
    ...PLATFORM_FOLDERS.map(own => ({
        files: [`${PLATFORMS_DIR}/${own}/**/*.test.ts`],
        rules: { 'no-restricted-syntax': ['error', ...crossPlatformDynamicImportRules(own)] },
    })),
    {
        /* The mabel commands are CLIs: stdout is their output. */
        files: [
            'packages/daemon/src/cli/cli.ts',
            'packages/daemon/src/assets/extract-cli.ts',
            'packages/sdk/bin/**',
        ],
        rules: { 'no-console': 'off' },
    },
    {
        /* at zero here, so an error (lint-caps.md) */
        files: ['scripts/**'],
        rules: {
            'no-nested-ternary': 'error',
            'id-length': ['error', NAME_LENGTH],
            'mabel/short-name': ['error', { exceptions: SHORT_NAMES }],
        },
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
        /* @vitest/eslint-plugin's recommended rules (#227), every one as `warn` and capped in
         * lint-caps.json like any new rule: they catch focused or skipped tests and a test with
         * no assertion (testing.md: never skip a test). A rule is promoted to `error` once its
         * count is zero everywhere. */
        files: ['**/*.test.ts', '**/*.test.tsx'],
        plugins: { vitest },
        rules: {
            ...Object.fromEntries(
                Object.keys(vitest.configs.recommended.rules).map(name => [name, 'warn']),
            ),
            /* vitest takes `expect(value, message)`; the rule's default of one argument flags it. */
            'vitest/valid-expect': ['warn', { maxArgs: 2 }],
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
                navigator: 'readonly',
                requestAnimationFrame: 'readonly',
            },
        },
    },
    {
        /* the site's own scripts, which run in the visitor's browser (docs/specs/site.md) */
        files: ['tools/site/browser/**'],
        languageOptions: {
            globals: Object.fromEntries(
                [
                    'DOMParser',
                    'IntersectionObserver',
                    'ResizeObserver',
                    'addEventListener',
                    'clearInterval',
                    'getComputedStyle',
                    'history',
                    'innerHeight',
                    'location',
                    'matchMedia',
                    'performance',
                    'requestAnimationFrame',
                    'scrollTo',
                    'scrollY',
                    'setInterval',
                ].map(name => [name, 'readonly']),
            ),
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
                WebSocket: 'readonly',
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
