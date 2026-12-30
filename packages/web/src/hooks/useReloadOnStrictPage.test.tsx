import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PairingView } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import { useReloadOnStrictPage } from './useReloadOnStrictPage.js';

function Probe(props: { asker: PairingView['asker'] | undefined; reload: () => void }) {
    useReloadOnStrictPage(props.asker, props.reload);
    return null;
}

function servedPolicy(policy: 'strict' | 'guides' | null) {
    document.head.querySelectorAll('meta[name="gameslate-policy"]').forEach(m => m.remove());
    if (policy === null) return;
    const meta = document.createElement('meta');
    meta.name = 'gameslate-policy';
    meta.content = policy;
    document.head.append(meta);
}

describe('a page served the strict policy that finds itself paired loads again once (PAIRING-70)', () => {
    beforeEach(() => sessionStorage.clear());
    afterEach(() => servedPolicy(null));

    it('PAIRING-70: paired on a strict page, it reloads, and a second time on the page it then gets, never', () => {
        servedPolicy('strict');
        const reload = vi.fn();
        const view = render(<Probe asker="unpaired" reload={reload} />);
        expect(reload).not.toHaveBeenCalled();
        view.rerender(<Probe asker="paired" reload={reload} />);
        expect(reload).toHaveBeenCalledTimes(1);
        /* the reloaded page is strict again (no cookie): it is paired and still does not loop */
        view.unmount();
        render(<Probe asker="paired" reload={reload} />);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('PAIRING-70: the device that claims after a reset reloads once it is the primary device', () => {
        servedPolicy('strict');
        const reload = vi.fn();
        const view = render(<Probe asker="unpaired" reload={reload} />);
        view.rerender(<Probe asker="primary" reload={reload} />);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('PAIRING-70: an unpaired page, a page served the guides’ policy and the PC’s own page do not reload', () => {
        const reload = vi.fn();
        servedPolicy('strict');
        render(<Probe asker="unpaired" reload={reload} />);
        render(<Probe asker={undefined} reload={reload} />);
        servedPolicy('guides');
        render(<Probe asker="paired" reload={reload} />);
        servedPolicy(null);
        render(<Probe asker="primary" reload={reload} />);
        expect(reload).not.toHaveBeenCalled();
    });

    it('PAIRING-70: a page that got the guides’ policy lets a later claim reload again', () => {
        const reload = vi.fn();
        servedPolicy('strict');
        render(<Probe asker="paired" reload={reload} />);
        expect(reload).toHaveBeenCalledTimes(1);
        servedPolicy('guides');
        render(<Probe asker="paired" reload={reload} />);
        servedPolicy('strict');
        render(<Probe asker="paired" reload={reload} />);
        expect(reload).toHaveBeenCalledTimes(2);
    });
});
