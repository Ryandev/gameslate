import { useEffect, useState } from 'react';
import type { EnginePin } from './engineBuild.js';
import { verifyEngine } from './engineGuard.js';
import { loadEngineInfo, type EngineState } from './engineInfo.js';

/** The engine's state: described, then checked to be the one build the page reads (DEMO-04). */
export function useEngineState(pin: EnginePin): EngineState {
    const [engine, setEngine] = useState<EngineState>({ state: 'loading' });
    useEffect(() => {
        let cancelled = false;
        const get = window.fetch.bind(window);
        void loadEngineInfo(get)
            .then(s => verifyEngine(get, s, pin))
            .then(s => {
                if (!cancelled) setEngine(s);
            });
        return () => {
            cancelled = true;
        };
    }, [pin]);
    return engine;
}
