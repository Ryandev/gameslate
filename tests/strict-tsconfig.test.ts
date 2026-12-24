import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const strict = path.join(root, 'tsconfig.strict.json');

/** Packages that may stay off the strict config, each with why. None today. */
const exempt = new Map<string, string>();

const packages = fs
    .readdirSync(path.join(root, 'packages'), { withFileTypes: true })
    .filter(
        d => d.isDirectory() && fs.existsSync(path.join(root, 'packages', d.name, 'tsconfig.json')),
    )
    .map(d => d.name)
    .filter(name => !exempt.has(name));

describe('strict tsconfig', () => {
    it('finds the packages', () => {
        expect(packages.length).toBeGreaterThan(0);
    });

    it.each(packages)('STRICT-01: packages/%s extends tsconfig.strict.json', name => {
        const file = path.join(root, 'packages', name, 'tsconfig.json');
        const config: { extends?: string } = JSON.parse(fs.readFileSync(file, 'utf8'));
        expect(config.extends).toBeDefined();
        expect(path.resolve(path.dirname(file), config.extends ?? '')).toBe(strict);
    });
});
