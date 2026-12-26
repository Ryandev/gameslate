import type { KeyObject } from 'node:crypto';
import type { NodePin } from './package-windows-tester.mjs';

export const SIGNED_KINDS: { statement: string; manifest: string; linuxManifest: string };
export type SignedKind = 'statement' | 'manifest' | 'linuxManifest';
export const LINUX_PRODUCT: string;
export const RELEASE_DOWNLOADS: string;
export function linuxManifestText(input: {
    version: string;
    tarName: string;
    tar: Buffer;
    serial: number;
    notes: string;
}): string;
export const PRODUCT: string;
export const MAX_NOTES_CHARS: number;
export const MAX_STATEMENT_DAYS: number;
export function publicKeyText(key: KeyObject): string;
export function publicKeyFrom(text: string): KeyObject;
export function keyId(text: string): string;
export function privateKeyFrom(pem: string, passphrase?: string): KeyObject;
export function signFile(kind: SignedKind, bytes: Buffer, privateKey: KeyObject): string;
export function verifyFile(
    kind: SignedKind,
    bytes: Buffer,
    signatureText: string,
    publicText: string,
): void;
export function readRootKey(text: string): string | null;
export function rootKeyFile(publicKey: string): string;
export function statementEndMs(date: string): number;
export function notAfterDate(nowMs: number, days: number): string;
export function statementText(serial: number, releaseKey: string | null, notAfter: string): string;
export function parseStatement(text: string): {
    serial: number;
    releaseKey: string | null;
    notAfter: string;
};
export function releaseNotes(text: string): string;
export interface LockPlugin {
    id: string;
    version: string;
    sha256: string;
}
export function checkPluginsMatchLock(
    files: Map<string, Buffer>,
    root: string,
    lockPlugins: readonly LockPlugin[],
): void;
export function manifestText(input: {
    version: string;
    zipName: string;
    zip: Buffer;
    lock: { plugins: readonly LockPlugin[] };
    nodePin: NodePin;
    notes: string;
}): string;
export function isInside(dir: string, file: string): boolean;
export function writePrivateKey(
    repoRoot: string,
    file: string,
    key: KeyObject,
    passphrase?: string,
): void;
