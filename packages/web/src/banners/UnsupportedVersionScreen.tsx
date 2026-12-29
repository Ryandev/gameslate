import type { UnsupportedVersion } from '@gameslate/sdk';
import type { SettingsPageId } from '../settings/settings-route.js';
import type { ConsentState } from '../session/consent-messages.js';
import { consentSpeaksOf } from './ConsentBanners.js';

const STEAM_TOOL = '"Force the use of a specific Steam Play compatibility tool"';

/** Which version to choose in Steam, in the core's fixed words (SHELL-72): the system is one of
 * two the core derived, never a word of a plugin's. */
export function whereItWorks(system: NonNullable<UnsupportedVersion['useVersion']>): string {
    const how = system === 'Linux' ? `uncheck ${STEAM_TOOL}` : `tick ${STEAM_TOOL} and pick one`;
    return `Where it works: choose the ${system} version. In Steam, Properties, Compatibility, ${how}.`;
}

/** The notice to say in plain words now, or null: none while a game streams, and none where the
 * first-time read prompt already speaks of the same line (SETTINGS-115). */
export function versionToSay(live: {
    unsupportedVersion?: UnsupportedVersion | null;
    unsupportedGame: string | null;
    consent: ConsentState | null;
    isGameRunning: boolean;
}): UnsupportedVersion | null {
    if (live.isGameRunning || consentSpeaksOf(live.consent, live.unsupportedGame)) return null;
    return live.unsupportedVersion ?? null;
}

/** The sentence, naming the game as the core's own listing does (SHELL-32). */
export function unsupportedSentence(version: UnsupportedVersion): string {
    return `We found ${version.game ?? 'a game GameSlate knows'}, but this version isn't supported yet.`;
}

/**
 * SHELL-32 to 39: a game GameSlate knows is running in a version no plugin has checked. Said in
 * plain words in the page's body, where the Map would be. Every word is the core's, or a plain
 * token it checked (`UnsupportedVersionSchema`); the one link is the support page's address and
 * nothing else, so nothing about the player, the PC or the build leaves with a tap.
 */
export function UnsupportedVersionScreen({
    version,
    onOpenSettings,
}: {
    version: UnsupportedVersion;
    onOpenSettings: (page: SettingsPageId) => void;
}) {
    return (
        <main className="fm-main unsupported-version">
            <div className="unsupported-version-card" role="status">
                <h2 className="unsupported-version-sentence">{unsupportedSentence(version)}</h2>
                {version.works.length > 0 && (
                    <p className="unsupported-version-works">
                        Works with: {version.works.join(', ')}
                    </p>
                )}
                {version.useVersion !== undefined && (
                    <p className="unsupported-version-where">{whereItWorks(version.useVersion)}</p>
                )}
                <p>Check Settings → Plugins for a newer plugin that supports it.</p>
                <div className="unsupported-version-actions">
                    <button
                        type="button"
                        className="unsupported-version-button"
                        onClick={() => onOpenSettings('plugins')}
                    >
                        Open Settings
                    </button>
                    {version.supportUrl !== null && (
                        <a
                            className="unsupported-version-link"
                            href={version.supportUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                        >
                            See the support page
                        </a>
                    )}
                </div>
                {version.buildId !== null && (
                    <p className="unsupported-version-build">
                        <span>For a problem report</span> <code>{version.buildId}</code>
                    </p>
                )}
            </div>
        </main>
    );
}
