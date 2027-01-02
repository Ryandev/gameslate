/*
 * The files a new plugin repo gets as copies of the core's own, byte for byte: `[path in the
 * plugin repo, path in the core]`. One table for the two that read it: the sdk's template tests
 * (a scaffold carries each unchanged) and `tools/plugin-claude-sync.mjs` (`yarn plugins:claude`
 * brings each repo's copy up to date, with the older-or-edited rule). Why: a core change to one
 * of these (the lease, the hook's identity check) reached the plugin repos by hand, and the repos
 * sat on the old copy with no tool saying so (#658).
 *
 * A copied file runs in every plugin repo, so a new one is tried by the scaffold test
 * (`template-scaffold.test.ts`) first. A test's example home folder is put together from parts
 * (`['', 'home', 'alice'].join('/')`): every repo's machine-paths test refuses it whole. A tool
 * reads git (a remote's address) rather than a variable, which every repo's `.env.local.example`
 * would have to list. Why: both failed there and nowhere else (2026-12-30).
 */
export const CORE_COPIES = [
    ['plugin/tracked-documents.test.ts', 'tests/tracked-documents.test.ts'],
    /* and the same by first bytes: a picture, sound, archive or ROM under any name (TEMPLATE-16) */
    ['tools/tracked-binaries.mjs', 'tools/tracked-binaries.mjs'],
    ['tools/tracked-binaries.d.mts', 'tools/tracked-binaries.d.mts'],
    ['plugin/tracked-binaries.test.ts', 'tests/tracked-binaries.test.ts'],
    ['plugin/decomp-search.test.ts', 'tests/decomp-search.test.ts'],
    /* a commit can only follow a check that exited 0, in plugin repos as in the core */
    ['tools/check-and-commit.mjs', 'tools/check-and-commit.mjs'],
    ['tools/check-and-commit.d.mts', 'tools/check-and-commit.d.mts'],
    ['plugin/check-and-commit.test.ts', 'tests/check-and-commit.test.ts'],
    /* and lint the named files here before a remote check sends them (REMOTE-48, REMOTE-49) */
    ['tools/new-lint-problems.mjs', 'tools/new-lint-problems.mjs'],
    ['tools/new-lint-problems.d.mts', 'tools/new-lint-problems.d.mts'],
    ['tools/eslint-untyped.config.mjs', 'tools/eslint-untyped.config.mjs'],
    ['plugin/new-lint-problems.test.ts', 'tests/new-lint-problems.test.ts'],
    /* and may run that check on the gaming PC (`--remote`, docs/specs/remote-check.md) */
    ['tools/remote-check.mjs', 'tools/remote-check.mjs'],
    ['tools/remote-check.d.mts', 'tools/remote-check.d.mts'],
    ['plugin/remote-check.test.ts', 'tests/remote-check.test.ts'],
    /* and stops that run on the PC when the check here is stopped (REMOTE-17) */
    ['tools/remote-check-watch.mjs', 'tools/remote-check-watch.mjs'],
    ['tools/remote-check-watch.d.mts', 'tools/remote-check-watch.d.mts'],
    /* and ends a run whose laptop vanished, by a lease the watchdog renews (REMOTE-24) */
    ['tools/remote-check-lease.mjs', 'tools/remote-check-lease.mjs'],
    ['tools/remote-check-lease.d.mts', 'tools/remote-check-lease.d.mts'],
    ['plugin/remote-check-watch.test.ts', 'tests/remote-check-watch.test.ts'],
    ['tools/local-env.mjs', 'tools/local-env.mjs'],
    ['tools/local-env.d.mts', 'tools/local-env.d.mts'],
    /* full checks wait for a quiet machine, holding the same markers as the core's */
    ['tools/wait-for-quiet.mjs', 'tools/wait-for-quiet.mjs'],
    ['tools/wait-for-quiet.d.mts', 'tools/wait-for-quiet.d.mts'],
    ['plugin/wait-for-quiet.test.ts', 'tests/wait-for-quiet.test.ts'],
    /* acceptance criteria tied to their tests, in plugin repos as in the core */
    ['tools/spec-trace.mjs', 'tools/spec-trace.mjs'],
    /* the dependency audit, in plugin repos as in the core */
    ['tools/audit-deps.mjs', 'tools/audit-deps.mjs'],
    ['tools/audit-deps.d.mts', 'tools/audit-deps.d.mts'],
    ['plugin/audit-deps.test.ts', 'tests/audit-deps.test.ts'],
    /* and its nightly run, which opens an issue for each failing advisory (#225, TEMPLATE-17) */
    ['tools/audit-issues.mjs', 'tools/audit-issues.mjs'],
    ['tools/audit-issues.d.mts', 'tools/audit-issues.d.mts'],
    ['tools/audit-sync.mjs', 'tools/audit-sync.mjs'],
    ['.github/workflows/audit.yml', '.github/workflows/audit.yml'],
    ['tools/spec-trace.d.mts', 'tools/spec-trace.d.mts'],
    ['plugin/spec-trace.test.ts', 'tests/spec-trace.test.ts'],
    /* the token check the hook and CI share (security audit 2026-12-12, L5) */
    ['tools/secret-check.sh', 'tools/secret-check.sh'],
    ['tools/secret-patterns.ere', 'tools/secret-patterns.ere'],
    ['plugin/secret-check.test.ts', 'tests/secret-check.test.ts'],
    /* commits only under identities .mailmap declares (#224) */
    ['tools/identity-check.mjs', 'tools/identity-check.mjs'],
    ['tools/identity-check.d.mts', 'tools/identity-check.d.mts'],
    ['plugin/identity-check.test.ts', 'tests/identity-check.test.ts'],
    /* nothing says the project's old name, once the repo's own list switches it on (BRAND-06) */
    ['tools/old-name.mjs', 'tools/old-name.mjs'],
    ['tools/old-name.d.mts', 'tools/old-name.d.mts'],
    ['plugin/old-name.test.ts', 'tests/old-name.test.ts'],
    /* a release's page, made from its notes and checked against what changed (RELPAGE-01 to 13) */
    ['tools/release-notes.mjs', 'tools/release-notes.mjs'],
    ['tools/release-notes.d.mts', 'tools/release-notes.d.mts'],
    ['tools/release-private.mjs', 'tools/release-private.mjs'],
    ['tools/release-private.d.mts', 'tools/release-private.d.mts'],
    ['tools/release-draft.mjs', 'tools/release-draft.mjs'],
    ['tools/release-fit.mjs', 'tools/release-fit.mjs'],
    ['tools/release-fit.d.mts', 'tools/release-fit.d.mts'],
    ['tools/release-draft.d.mts', 'tools/release-draft.d.mts'],
    ['tools/release-page.mjs', 'tools/release-page.mjs'],
    ['tools/release-page.d.mts', 'tools/release-page.d.mts'],
    ['plugin/release-page.test.ts', 'tests/release-page.test.ts'],
    /* and what it asks of the disc and cartridge tests: a record that they ran (RELPAGE-17, 18) */
    ['tools/gated-tests.mjs', 'tools/gated-tests.mjs'],
    ['tools/gated-tests.d.mts', 'tools/gated-tests.d.mts'],
    ['plugin/gated-tests.test.ts', 'tests/gated-tests.test.ts'],
    /* a shared_save label names its save (TEMPLATE-23); the template's own file, for the core has no such game */
    [
        'plugin/verification-evidence.test.ts',
        'packages/sdk/template/plugin/verification-evidence.test.ts',
    ],
    /* a game not listed yet gets the pack checks too (TEMPLATE-25); the core has no such game either */
    ['plugin/unlisted-games.test.ts', 'packages/sdk/template/plugin/unlisted-games.test.ts'],
    /* a listed game says what ships unseen (TEMPLATE-27) and holds its marks against its scripts (TEMPLATE-28) */
    ['plugin/caveats.test.ts', 'packages/sdk/template/plugin/caveats.test.ts'],
    ['plugin/marks-held.ts', 'packages/sdk/template/plugin/marks-held.ts'],
    ['plugin/marks-held.test.ts', 'packages/sdk/template/plugin/marks-held.test.ts'],
    /* actions pinned to commits, read-only tokens, Dependabot (security audit 2026-12-12, L8) */
    ['plugin/workflow-pins.test.ts', 'tests/workflow-pins.test.ts'],
    ['.github/dependabot.yml', '.github/dependabot.yml'],
];

/**
 * The template's files a repo holds with its own id for `{{id}}`: `[path in the plugin repo, path
 * in the sdk template]`. Kept in step by the same older-or-edited rule (PCSYNC-14).
 */
export const FILLED_COPIES = [['.github/workflows/release.yml', 'github/workflows/release.yml']];

/**
 * The files that must move with the copies but differ per repo (a name, a list the repo adds
 * to): `[path in the plugin repo, path in the sdk template]`. The sync names a line of the
 * template's that the repo's file lacks and never writes them.
 */
export const COMPANION_FILES = [
    ['.mailmap', 'mailmap'],
    ['.githooks/pre-commit', 'githooks/pre-commit'],
    ['vitest.config.ts', 'vitest.config.ts'],
    ['eslint.config.mjs', 'eslint.config.mjs'],
    ['plugin/env-example.test.ts', 'plugin/env-example.test.ts'],
    ['plugin/sandbox-globals.test.ts', 'plugin/sandbox-globals.test.ts'],
    ['plugin/held-marks.ts', 'plugin/held-marks.ts'],
];
