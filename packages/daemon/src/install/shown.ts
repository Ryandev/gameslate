import { FILE_GRANT_KEY_PREFIX, type PluginManifest, type PluginPermission } from '@mabelguide/sdk';
import type { AddressPreview } from './address.js';
import { sha256Of, type Fetched } from './fetch-plugin.js';

/*
 * What is installed is what was shown (PLUGINS-112). A card's answer carries a hash over all it was
 * drawn from; Install and Update send it back, and it is worked out again from what is there then.
 */

const hashOf = (parts: readonly unknown[]): string =>
    sha256Of(Buffer.from(JSON.stringify(parts), 'utf8'));

/** The Add card: the manifest as read, its zip, and every line the card draws beside it, the copy
 * it replaces and both addresses included. */
export const shownOnAdd = (
    fetched: Fetched,
    { preview, fetches }: Omit<AddressPreview, 'shown'>,
): string =>
    hashOf([
        fetched.manifest,
        fetched.kind === 'manifest' ? fetched.bundle.url : null,
        preview,
        fetches,
    ]);

/** A waiting update: the version it names, as read, against what is installed and accepted. The
 * file lines its yes covers are compared one by one (FILES-48). */
export const shownOnUpdate = (
    entry: { url: string; version: string; permissions: readonly PluginPermission[] },
    pending: {
        manifest: PluginManifest;
        bundle: { url: string; sha256: string };
        wants: readonly PluginPermission[];
    },
): string =>
    hashOf([
        entry.url,
        entry.version,
        entry.permissions.map(({ key, label }) => [key, label]),
        pending.manifest,
        pending.bundle.url,
        pending.bundle.sha256,
        pending.wants.map(want => want.key).filter(key => !key.startsWith(FILE_GRANT_KEY_PREFIX)),
    ]);
