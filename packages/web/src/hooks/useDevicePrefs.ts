import { useState } from 'react';
import { loadJson, readSaved, STORAGE_KEYS } from '../appConfig.js';
import { LlmSettingsSchema, type LlmSettings } from '../llm.js';
import { z } from 'zod';
import {
    chatOptionsFromSaved,
    inventoryOptionsFromSaved,
    mapOptionsFromSaved,
    missionsOptionsFromSaved,
} from '../prefs.js';

const REF_OPEN_KEY = 'gameslate.refOpen';
const DEFAULT_LLM: LlmSettings = { provider: 'anthropic', model: 'claude-sonnet-5-5', apiKey: '' };

/** State saved as JSON under `key` whenever it's set. */
function useSavedJson<T>(key: string, init: () => T): [T, (next: T) => void] {
    const [value, setValue] = useState<T>(init);
    const set = (next: T) => {
        setValue(next);
        localStorage.setItem(key, JSON.stringify(next));
    };
    return [value, set];
}

/** State saved as a plain string under `key` whenever it's set. */
function useSavedString(key: string, init: () => string): [string, (next: string) => void] {
    const [value, setValue] = useState(init);
    const set = (next: string) => {
        setValue(next);
        localStorage.setItem(key, next);
    };
    return [value, set];
}

/** Quick Reference accordion: open/closed per section, keyed `${gameId}:${sectionId}`. */
function useRefOpen() {
    const [refOpen, setRefOpen] = useState<Record<string, boolean>>(() =>
        loadJson(REF_OPEN_KEY, z.record(z.string(), z.boolean()), {}),
    );
    const toggleRefSection = (key: string, current: boolean) =>
        setRefOpen(prev => {
            const next = { ...prev, [key]: !current };
            try {
                localStorage.setItem(REF_OPEN_KEY, JSON.stringify(next));
            } catch {
                /* storage full or blocked: the section still toggles for this visit */
            }
            return next;
        });
    return { refOpen, toggleRefSection };
}

/** Everything this device remembers about how it's set up (per device, not per game). */
export function useDevicePrefs(urlToken: string | undefined) {
    const [mapOptions, setMapOptions] = useSavedJson(STORAGE_KEYS.mapOptions, () =>
        mapOptionsFromSaved(readSaved(STORAGE_KEYS.mapOptions)),
    );
    const [inventoryOptions, setInventoryOptions] = useSavedJson(
        STORAGE_KEYS.inventoryOptions,
        () => inventoryOptionsFromSaved(readSaved(STORAGE_KEYS.inventoryOptions)),
    );
    const [missionsOptions, setMissionsOptions] = useSavedJson(STORAGE_KEYS.missionsOptions, () =>
        missionsOptionsFromSaved(readSaved(STORAGE_KEYS.missionsOptions)),
    );
    const [chatOptions, setChatOptions] = useSavedJson(STORAGE_KEYS.chatOptions, () =>
        chatOptionsFromSaved(readSaved(STORAGE_KEYS.chatOptions)),
    );
    const [llmSettings, setLlmSettings] = useSavedJson(STORAGE_KEYS.llmSettings, () =>
        loadJson(STORAGE_KEYS.llmSettings, LlmSettingsSchema, DEFAULT_LLM),
    );
    const [pairingToken, setPairingToken] = useSavedString(
        STORAGE_KEYS.pairingToken,
        () => urlToken ?? localStorage.getItem(STORAGE_KEYS.pairingToken) ?? '',
    );
    const [registryUrl, setRegistryUrl] = useSavedString(
        STORAGE_KEYS.registryUrl,
        () => localStorage.getItem(STORAGE_KEYS.registryUrl) ?? '/registry',
    );
    const { refOpen, toggleRefSection } = useRefOpen();
    return {
        mapOptions,
        setMapOptions,
        inventoryOptions,
        setInventoryOptions,
        missionsOptions,
        setMissionsOptions,
        chatOptions,
        setChatOptions,
        llmSettings,
        setLlmSettings,
        pairingToken,
        setPairingToken,
        registryUrl,
        setRegistryUrl,
        refOpen,
        toggleRefSection,
    };
}
