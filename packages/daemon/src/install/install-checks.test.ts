import { SDK_API, type PluginManifest } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { pcProblemOf } from './install-checks.js';

const manifestOf = (sdkApi: number): PluginManifest => ({ sdkApi }) as PluginManifest;

describe('SETTINGS-50, SETTINGS-832: the contract a core takes is its own', () => {
    it('refuses contract 4 in plain words', () => {
        expect(pcProblemOf(manifestOf(4), () => null)).toBe(
            `built for plugin contract 4, this core speaks ${SDK_API}`,
        );
    });

    it('takes its own contract, and asks the folder rule', () => {
        expect(pcProblemOf(manifestOf(SDK_API), () => null)).toBeNull();
        expect(pcProblemOf(manifestOf(SDK_API), () => 'no folder')).toBe('no folder');
    });
});
