import { describe, expect, it } from 'vitest';
import { GameBuildSchema } from './plugin-package/manifest-schema.js';
import { ServerWsMessageSchema } from './types-schema.js';
import { BuildVersionSchema, UnsupportedVersionSchema } from './unsupported-version-schema.js';

const notice = { game: 'Game', works: ['9.1.2'], supportUrl: null, buildId: 'abc' };

describe('the version labels a plugin lists', () => {
    it.each(['9.1.2', 'v1.0', 'NTSC-U', '1.0+rc_2'])('SHELL-34: takes %s', label => {
        expect(BuildVersionSchema.safeParse(label).success).toBe(true);
        expect(
            GameBuildSchema.safeParse({ id: 'b', name: 'n', kind: 'program', version: label })
                .success,
        ).toBe(true);
    });

    it.each([
        'Update now at https://evil.example',
        '9.1 2',
        '<b>9</b>',
        '',
        '.9',
        'x'.repeat(25),
        '9\u202e',
    ])('SHELL-39: refuses %j, in the listing as well as on the wire', label => {
        expect(BuildVersionSchema.safeParse(label).success).toBe(false);
        expect(
            GameBuildSchema.safeParse({ id: 'b', name: 'n', kind: 'program', version: label })
                .success,
        ).toBe(false);
    });
});

describe('what the page is told of an unchecked version', () => {
    it('SHELL-39: accepts the core-made notice, and no extra field a plugin could use', () => {
        expect(UnsupportedVersionSchema.safeParse(notice).success).toBe(true);
        expect(UnsupportedVersionSchema.safeParse({ ...notice, said: 'hi' }).success).toBe(false);
    });

    it.each([
        'https://evil.example/issues',
        'https://github.com/a/b/issues?id=secret',
        'https://github.com/a/b',
        'http://github.com/a/b/issues',
        'javascript:alert(1)',
    ])('SHELL-38: the one link is a GitHub issues page and nothing else: %s is refused', url => {
        expect(UnsupportedVersionSchema.safeParse({ ...notice, supportUrl: url }).success).toBe(
            false,
        );
    });

    it('SHELL-38: the link takes no query, and the build id no URL', () => {
        expect(
            UnsupportedVersionSchema.safeParse({
                ...notice,
                supportUrl: 'https://github.com/mabelguide/mabelguide-shipofharkinian/issues',
            }).success,
        ).toBe(true);
        expect(
            UnsupportedVersionSchema.safeParse({ ...notice, buildId: 'https://x.example/?a=b' })
                .success,
        ).toBe(false);
    });

    it('SHELL-33: rides on game:unsupported and the hello, and is optional on both', () => {
        expect(
            ServerWsMessageSchema.safeParse({
                type: 'game:unsupported',
                detail: 'x',
                version: notice,
            }).success,
        ).toBe(true);
        expect(
            ServerWsMessageSchema.safeParse({ type: 'game:unsupported', detail: null }).success,
        ).toBe(true);
        expect(
            ServerWsMessageSchema.safeParse({
                type: 'hello',
                protocolVersion: 1,
                sessionId: 's',
                seq: 1,
                hostname: 'h',
                activeGameId: null,
                stateSchemaVersion: null,
                unsupportedVersion: notice,
            }).success,
        ).toBe(true);
    });
});
