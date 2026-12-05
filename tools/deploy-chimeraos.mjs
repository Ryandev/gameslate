#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginRsyncs } from './deploy-plugins.mjs';
import { requireLocalEnv } from './local-env.mjs';
import { treeKey, unverifiedReason } from './verify-stamp.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registryRoot = path.resolve(repoRoot, '../gameslate-registry');
const host = requireLocalEnv(
    'GAMESLATE_PC',
    'the gaming PC as an ssh target, e.g. gamer@gaming-pc.local',
);

/* Only a tree `yarn verify` passed on (check, build, ui:demo) goes to the PC (issue #10). */
const unverified = unverifiedReason(repoRoot, treeKey(repoRoot));
if (unverified) {
    console.error(`Refusing to deploy: ${unverified}. Run yarn verify, then deploy.`);
    process.exit(1);
}

console.log(`Syncing GameSlate daemon, web UI & registry to ${host}...`);
execFileSync(
    'rsync',
    [
        '-az',
        path.join(repoRoot, 'dist/gameslate.mjs'),
        path.join(repoRoot, 'dist/quickjs.wasm'),
        path.join(repoRoot, 'dist/webp_enc.wasm'),
        path.join(repoRoot, 'dist/webp_enc.LICENSE'),
        `${host}:~/.local/share/gameslate/`,
    ],
    { stdio: 'inherit' },
);
/* the preset plugins built with this core, each into its own folder (deploy-plugins.mjs) */
for (const args of pluginRsyncs(
    path.join(repoRoot, 'dist/plugins'),
    `${host}:~/.local/share/gameslate/plugins`,
)) {
    execFileSync('rsync', args, { stdio: 'inherit' });
}
/* the N64 launch wrapper the Steam shortcuts run, and the agents' test launcher (gaming-pc.md) */
execFileSync(
    'rsync',
    [
        '-az',
        path.join(repoRoot, 'deploy/n64-gameslate'),
        path.join(repoRoot, 'deploy/gs-game'),
        `${host}:~/.local/bin/`,
    ],
    { stdio: 'inherit' },
);
execFileSync(
    'rsync',
    [
        '-az',
        '--delete',
        `${path.join(repoRoot, 'packages/web/dist')}/`,
        `${host}:~/.local/share/gameslate/web/`,
    ],
    { stdio: 'inherit' },
);
if (fs.existsSync(registryRoot)) {
    execFileSync(
        'rsync',
        [
            '-az',
            '--delete',
            '--exclude=.git',
            `${registryRoot}/`,
            `${host}:~/.local/share/gameslate/registry/`,
        ],
        { stdio: 'inherit' },
    );
}

// Provision server-side Claude 'team' token (mode 0600) if ~/.config/claude-tokens.json exists locally
const tokensPath = path.join(os.homedir(), '.config', 'claude-tokens.json');
if (fs.existsSync(tokensPath)) {
    const raw = JSON.parse(fs.readFileSync(tokensPath, 'utf8'));
    const team = (raw.accounts ?? []).find(a => a.name === 'team');
    if (team?.token) {
        const llmJson =
            JSON.stringify(
                {
                    provider: 'anthropic',
                    account: 'team',
                    model: 'claude-sonnet-5-5',
                    token: team.token,
                },
                null,
                2,
            ) + '\n';
        const r = spawnSync(
            'ssh',
            [
                host,
                'mkdir -p -m 700 ~/.config/gameslate && umask 077 && cat > ~/.config/gameslate/llm.json',
            ],
            { input: llmJson, stdio: ['pipe', 'inherit', 'inherit'] },
        );
        if (r.status !== 0) {
            throw new Error('Failed writing ~/.config/gameslate/llm.json on remote host');
        }
        console.log('Provisioned ~/.config/gameslate/llm.json (account: team, mode 0600).');
    }
}

execFileSync('ssh', [host, 'systemctl --user restart gameslate.service'], { stdio: 'inherit' });
console.log('Restarted gameslate.service on remote host.');
