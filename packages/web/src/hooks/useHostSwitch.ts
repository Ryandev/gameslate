import { useEffect, useState } from 'react';
import {
    ASKED_KEY,
    carryHash,
    openReplacing,
    fetchHostNames,
    findReachableName,
    shouldOfferHostname,
} from '../banners/hostSwitch.js';

export type HostSwitchState =
    | { kind: 'hidden' }
    | { kind: 'offer'; names: string[] }
    | { kind: 'checking'; names: string[] }
    | { kind: 'found'; name: string }
    | { kind: 'unreachable'; names: string[] };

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
    navigate: url => openReplacing(url),
};

/** The once-per-origin offer to move from an IP address to this machine's .local name. */
export function useHostSwitch(env: HostSwitchEnv = browserEnv) {
    const [state, setState] = useState<HostSwitchState>({ kind: 'hidden' });
    const { location, storage } = env;

    useEffect(() => {
        if (!shouldOfferHostname(env.location.hostname, env.storage)) return;
        let live = true;
        void fetchHostNames(env.fetch).then(names => {
            if (live) setState({ kind: 'offer', names });
        });
        return () => {
            live = false;
        };
    }, [env]);

    const origin = (name: string) =>
        `${location.protocol}//${name}${location.port ? `:${location.port}` : ''}`;

    const check = async () => {
        if (state.kind !== 'offer') return;
        storage.setItem(ASKED_KEY, '1');
        setState({ kind: 'checking', names: state.names });
        const name = await findReachableName(state.names, origin, env.fetch);
        if (name === null) {
            setState({ kind: 'unreachable', names: state.names });
            return;
        }
        setState({ kind: 'found', name });
        env.navigate(`${origin(name)}${location.pathname}${location.search}${carryHash(storage)}`);
    };

    const dismiss = () => {
        storage.setItem(ASKED_KEY, '1');
        setState({ kind: 'hidden' });
    };

    return { state, check, dismiss };
}
