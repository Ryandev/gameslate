import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    folderNamesOf,
    PLUGIN_REPO_OWNERS,
    PLUGIN_REPO_PREFIXES,
    pluginNameOf,
    sameRepoName,
} from '../tools/plugin-repo-names.mjs';

describe('plugin repo names', () => {
    it.each([
        ['gameslate-ps1', 'ps1'],
        ['mabelguide-ps1', 'ps1'],
        ['gameslate', undefined],
        ['gameslate-', undefined],
        ['my-gameslate-ps1', undefined],
    ])('the plugin in %s', (name, plugin) => {
        expect(pluginNameOf(name)).toBe(plugin);
    });

    it('takes the two names of one repo as the same, and no others', () => {
        expect(sameRepoName('gameslate-ps1', 'mabelguide-ps1')).toBe(true);
        expect(sameRepoName('gameslate', 'gameslate')).toBe(true);
        expect(sameRepoName('gameslate-ps1', 'mabelguide-ps3')).toBe(false);
        expect(sameRepoName('gameslate', 'mabelguide')).toBe(false);
        expect(folderNamesOf('mabelguide-ps1')).toEqual(['mabelguide-ps1', 'gameslate-ps1']);
        expect(folderNamesOf('tools')).toEqual(['tools']);
    });

    /* the audit lists repos from GitHub by a command written in the skill: it has to ask both
     * owners, or a moved repo is published and never read */
    it('the copyright audit lists repos under both owners and both names', () => {
        const skill = fs.readFileSync(
            path.resolve(import.meta.dirname, '../.claude/skills/audit-copyright/SKILL.md'),
            'utf8',
        );
        for (const owner of PLUGIN_REPO_OWNERS) expect(skill).toContain(`gh repo list ${owner} `);
        for (const prefix of PLUGIN_REPO_PREFIXES)
            expect(skill).toContain(`startswith("${prefix.slice(0, -1)}")`);
    });
});
