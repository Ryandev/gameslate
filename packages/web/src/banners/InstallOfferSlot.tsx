import { useInstallOffer } from '../hooks/useInstallOffer.js';
import { InstallOfferBanner } from './InstallOfferBanner.js';

/** The offer to install a known plugin (SETTINGS-101), asked for only by a screen that may change
 * plugins (SETTINGS-124). */
export function InstallOfferSlot({ mayChange }: { mayChange: boolean }) {
    return <InstallOfferBanner api={useInstallOffer(mayChange)} />;
}
