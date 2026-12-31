import { useEffect, useState } from 'react';
import {
    isLanIpHost,
    lookForName,
    shouldOfferHostname,
    STAYED_KEY,
} from '../banners/hostSwitch.js';

export type HostSwitchState =
    /** asking the PC for its name, and trying it */
    | { kind: 'looking' }
    /** nothing to recommend: not looked for, not found, or answered */
    | { kind: 'none' }
    | { kind: 'found'; name: string };

/** What the hook touches outside React, so a test can stand in for the browser. */
export interface HostSwitchEnv {
    location: Pick<Location, 'protocol' | 'hostname' | 'port' | 'pathname' | 'search'>;
    storage: Pick<Storage, 'getItem' | 'setItem'>;
    fetch: typeof fetch;
    navigate: (url: string) => void;
}

/* One object for the app's life, read lazily, so it is a stable effect dependency. */
const browserEnv: HostSwitchEnv = {
    get location() {
        return window.location;
    },
    get storage() {
        return localStorage;
    },
    fetch: (input, init) => fetch(input, init),
    navigate: url => window.location.assign(url),
};

/** This page's own path at the .local name, with nothing after the query. */
export const addressAt = (location: HostSwitchEnv['location'], name: string) =>
    `${originAt(location, name)}${location.pathname}${location.search}`;

const originAt = ({ protocol, port }: HostSwitchEnv['location'], name: string) =>
    `${protocol}//${name}${port ? `:${port}` : ''}`;

/* Settings' row is for whoever stayed too (PAIRING-146); the pairing page's offer isn't */
const wanted = ({ location, storage }: HostSwitchEnv, evenIfStayed: boolean) =>
    evenIfStayed ? isLanIpHost(location.hostname) : shouldOfferHostname(location.hostname, storage);

/** Looks, by itself and once, for a .local name this device can open Mabel at (PAIRING-100). `may`
 * says whether this page may make the offer at all; a code on its way to the PC (`sending`) ends a
 * look, and nothing is opened while one is (PAIRING-101). */
export function useHostSwitch(
    {
        may,
        sending,
        evenIfStayed = false,
    }: { may: boolean; sending: boolean; evenIfStayed?: boolean },
    env: HostSwitchEnv = browserEnv,
) {
    const [state, setState] = useState<HostSwitchState>(() => ({
        kind: may && wanted(env, evenIfStayed) ? 'looking' : 'none',
    }));
    const looking = state.kind === 'looking';
    useEffect(() => {
        if (!looking) return undefined;
        if (sending) {
            setState({ kind: 'none' });
            return undefined;
        }
        const stop = new AbortController();
        let live = true;
        /* nothing to await: `lookForName` never rejects, and the state is the result */
        void lookForName(name => originAt(env.location, name), env.fetch, stop).then(name => {
            if (live) setState(name === null ? { kind: 'none' } : { kind: 'found', name });
        });
        return () => {
            live = false;
            stop.abort();
        };
    }, [env, looking, sending]);

    /** Opens the name, with nothing in the address: no settings, no code. A step in the history, for the
     * name was tried when the page opened and may be out of reach by now: Back returns here. */
    const open = () => {
        if (state.kind !== 'found' || sending) return;
        env.navigate(addressAt(env.location, state.name));
    };
    const stay = () => {
        env.storage.setItem(STAYED_KEY, '1');
        setState({ kind: 'none' });
    };
    return { state, open, stay };
}
