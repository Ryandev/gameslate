import { useCallback, useState } from 'react';
import type { PcFacts } from '../session/liveMessages.js';

/** What the PC last said of its other devices (FIRSTRUN-06, 08). The same facts again are no
 * change: a heartbeat every two seconds must not redraw the page. */
export function usePcFacts(): [PcFacts, (next: PcFacts) => void] {
    const [facts, setFacts] = useState<PcFacts>({ screensAway: null, networkOn: null });
    const set = useCallback(
        (next: PcFacts) =>
            setFacts(prev =>
                prev.screensAway === next.screensAway && prev.networkOn === next.networkOn
                    ? prev
                    : next,
            ),
        [],
    );
    return [facts, set];
}
