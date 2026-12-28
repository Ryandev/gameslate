/*
 * The core's type-safety rules for a plugin (the core's eslint.config.mjs, less its game-id and
 * console-boundary rules, which guard shared code). Rules start as `warn`; `yarn lint:caps` caps
 * each top folder's errors and warnings in lint-caps.json, and caps only go down. Promote a rule
 * to `error` once every folder is at 0 for it.
 */
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    {
        ignores: [
            '**/node_modules/**',
            'dist/**',
            'release/**',
            '.yarn/**',
            '**/*.d.ts',
            '**/*.d.mts',
        ],
    },
    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    {
        languageOptions: {
            parserOptions: {
                /* a TypeScript file outside tsconfig.json's include gets the default project */
                projectService: { allowDefaultProject: ['*.ts'] },
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            'no-eval': 'warn',
            'no-implied-eval': 'warn',
            'no-new-func': 'warn',
            '@typescript-eslint/no-explicit-any': 'warn',
            '@typescript-eslint/consistent-type-assertions': ['warn', { assertionStyle: 'never' }],
            '@typescript-eslint/no-non-null-assertion': 'warn',
            '@typescript-eslint/switch-exhaustiveness-check': 'warn',
            '@typescript-eslint/no-floating-promises': 'warn',
            '@typescript-eslint/consistent-type-imports': [
                'warn',
                { fixStyle: 'separate-type-imports' },
            ],
            '@typescript-eslint/no-unused-vars': [
                'warn',
                { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
            ],
            '@typescript-eslint/ban-ts-comment': [
                'warn',
                { 'ts-ignore': 'allow-with-description' },
            ],
            'no-console': ['warn', { allow: ['warn', 'error'] }],
        },
    },
    {
        files: ['**/*.test.ts'],
        rules: {
            '@typescript-eslint/consistent-type-assertions': 'off',
            '@typescript-eslint/no-non-null-assertion': 'off',
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
        },
    },
    {
        /* tools are CLIs: stdout is their output */
        files: ['tools/**', 'scripts/**'],
        rules: { 'no-console': 'off' },
    },
    {
        files: ['**/*.mjs', '**/*.js', '**/*.cjs'],
        ...tseslint.configs.disableTypeChecked,
        languageOptions: {
            /* keep disableTypeChecked's parserOptions: setting languageOptions here replaces them */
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
            },
        },
    },
);
