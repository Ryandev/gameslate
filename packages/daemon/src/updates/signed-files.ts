import { createHash, createPublicKey, verify } from 'node:crypto';
import { z } from 'zod';
import {
    PluginVersionSchema,
    ReleaseNotesSchema,
    Sha256Schema,
    type UpdateRefusal,
} from '@mabelguide/sdk';
import { unsafeEntryName } from '../install/zip.js';
import { windowsManifestProblem } from '../game-folders/windows-rule.js';

/*
 * The signed files of a tester release, as the updater checks them (docs/specs/updates.md,
 * UPDATES-02, 11, 13). The release tools make them (tools/update-signing.mjs): a copy of the
 * format that must exist because the bundle can't import a tool, held together by
 * tests/update-signing.test.ts, which signs there and verifies here.
 */

const SIGNED_KINDS = {
    statement: 'mabel-release-key-v1',
    manifest: 'mabel-update-manifest-v1',
    /* the Linux tarball's entry (linux-entry.ts) */
    linuxManifest: 'mabel-linux-manifest-v1',
    /* the signed plugin list (PLUGINS-14): its own label, so it never verifies as another kind */
    pluginList: 'mabel-plugin-list-v1',
} as const;
export type SignedKind = keyof typeof SIGNED_KINDS;

export const PRODUCT = 'mabel-windows-tester';
export const MAX_ZIP_BYTES = 512 * 1024 * 1024;
const MAX_FILES = 20_000;
const RAW_KEY_BYTES = 32;

/** A check that failed: the outcome Settings words (UPDATES-19). */
export class UpdateRefused extends Error {
    constructor(readonly reason: UpdateRefusal) {
        super(`update refused: ${reason}`);
    }
}

/** A public key's text: its 32 raw bytes in base64. */
export const PublicKeyTextSchema = z
    .string()
    .regex(/^[A-Za-z0-9+/]{43}=$/)
    .refine(t => Buffer.from(t, 'base64').length === RAW_KEY_BYTES, 'a 32-byte key');

const SignatureFileSchema = z
    .object({
        keyId: z.string().regex(/^[0-9a-f]{16}$/),
        signature: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
    })
    .strict();

const DateSchema = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(d => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), 'a real date');

export const StatementSchema = z
    .object({
        format: z.literal(1),
        serial: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        releaseKey: PublicKeyTextSchema.nullable(),
        notAfter: DateSchema,
    })
    .strict();
export type Statement = z.infer<typeof StatementSchema>;

/* a path inside the release's folder that unpacks to the same place on Windows as anywhere */
const FilePathSchema = z
    .string()
    .max(400)
    .refine(
        p => unsafeEntryName(p) === null && !p.includes(':') && windowsManifestProblem(p) === null,
        'a plain relative path',
    );

const VersionSchema = PluginVersionSchema;

export const UpdateManifestSchema = z
    .object({
        format: z.literal(1),
        product: z.literal(PRODUCT),
        version: VersionSchema,
        zip: z
            .object({
                name: z.string(),
                size: z.number().int().min(1).max(MAX_ZIP_BYTES),
                sha256: Sha256Schema,
            })
            .strict(),
        files: z
            .array(
                z
                    .object({
                        path: FilePathSchema,
                        size: z.number().int().min(0).max(MAX_ZIP_BYTES),
                        sha256: Sha256Schema,
                    })
                    .strict(),
            )
            .min(1)
            .max(MAX_FILES),
        node: z
            .object({ version: z.string().regex(/^v\d+\.\d+\.\d+$/), sha256: Sha256Schema })
            .strict(),
        notes: ReleaseNotesSchema,
    })
    .strict()
    .refine(m => m.zip.name === `Mabel-${m.version}-windows.zip`, 'the zip is named for it')
    .refine(
        m => new Set(m.files.map(f => f.path.toLowerCase())).size === m.files.length,
        'no two paths differ only in letter case',
    );
export type UpdateManifest = z.infer<typeof UpdateManifestSchema>;

export const sha256Hex = (bytes: Buffer): string =>
    createHash('sha256').update(bytes).digest('hex');

/** A key's id: the first 16 hex digits of the sha256 of its raw bytes. */
export const keyIdOf = (publicKey: string): string =>
    sha256Hex(Buffer.from(publicKey, 'base64')).slice(0, 16);

/** The bytes as JSON, or undefined, which a schema refuses. */
export function parseJson(bytes: Buffer): unknown {
    try {
        return JSON.parse(bytes.toString('utf8'));
    } catch {
        /* Recovered: unparseable bytes yield undefined, which the caller's schema check refuses */
        return undefined;
    }
}

/** Whether `signatureFile` is `publicKey`'s signature of `bytes` as `kind`. */
export function signedBy(
    kind: SignedKind,
    bytes: Buffer,
    signatureFile: Buffer,
    publicKey: string,
) {
    const sig = SignatureFileSchema.safeParse(parseJson(signatureFile));
    if (!sig.success || sig.data.keyId !== keyIdOf(publicKey)) return false;
    const key = createPublicKey({
        key: {
            kty: 'OKP',
            crv: 'Ed25519',
            x: Buffer.from(publicKey, 'base64').toString('base64url'),
        },
        format: 'jwk',
    });
    const message = Buffer.concat([Buffer.from(`${SIGNED_KINDS[kind]}\n`, 'utf8'), bytes]);
    return verify(null, message, key, Buffer.from(sig.data.signature, 'base64'));
}

/** What the updater keeps of the newest statement it accepted (update/state.json). */
export const SeenStatementSchema = z
    .object({
        serial: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        sha256: Sha256Schema,
    })
    .strict();
export type SeenStatement = z.infer<typeof SeenStatementSchema>;

/**
 * The release-key statement, checked against the built-in root key (UPDATES-13): refused when its
 * signature fails, it is older than the newest seen (or another at the same serial), or it has
 * ended by `nowMs`.
 */
export function checkStatement(
    file: { bytes: Buffer; signature: Buffer },
    rootKey: string,
    seen: SeenStatement | null,
    nowMs: number,
): Statement {
    const { bytes, signature } = file;
    if (!signedBy('statement', bytes, signature, rootKey))
        throw new UpdateRefused('statement-signature');
    const parsed = StatementSchema.safeParse(parseJson(bytes));
    if (!parsed.success) throw new UpdateRefused('statement-invalid');
    const statement = parsed.data;
    if (seen) {
        if (statement.serial < seen.serial) throw new UpdateRefused('statement-older');
        if (statement.serial === seen.serial && sha256Hex(bytes) !== seen.sha256)
            throw new UpdateRefused('statement-older');
    }
    if (nowMs > Date.parse(`${statement.notAfter}T23:59:59.999Z`))
        throw new UpdateRefused('statement-expired');
    return statement;
}

/** The update manifest, checked against the statement's release key before any field is read
 * (UPDATES-11). */
export function checkManifest(
    bytes: Buffer,
    signature: Buffer,
    releaseKey: string,
): UpdateManifest {
    if (!signedBy('manifest', bytes, signature, releaseKey))
        throw new UpdateRefused('manifest-signature');
    const parsed = UpdateManifestSchema.safeParse(parseJson(bytes));
    if (!parsed.success) throw new UpdateRefused('manifest-invalid');
    return parsed.data;
}

/** The built-in root key, or null for a build made before the maintainer made one (UPDATES-07);
 * throws for anything else. */
export function rootKeyOf(builtIn: unknown): string | null {
    if (builtIn === null) return null;
    return PublicKeyTextSchema.parse(builtIn);
}
