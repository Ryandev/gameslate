import { useState } from 'react';
import { loadJson, readSaved, STORAGE_KEYS } from '../appConfig.js';
import { llmSettingsFromSaved } from '../ai-settings.js';
import type { TokenUsage } from '../ai-protocols.js';
import { addReplyUsage, AI_USAGE_KEY, emptyUsage, UsageRecordSchema } from '../llm-usage.js';
import { z } from 'zod';
import {
    chatOptionsFromSaved,
    inventoryOptionsFromSaved,
    mapOptionsFromSaved,
    missionsOptionsFromSaved,
} from '../prefs.js';

const REF_OPEN_KEY = 'gameslate.refOpen';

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

/** This device's token count (SETTINGS-11), with a reply's usage added as it arrives. */
function useAiUsage() {
    const [aiUsage, setAiUsage] = useSavedJson(AI_USAGE_KEY, () =>
        loadJson(AI_USAGE_KEY, UsageRecordSchema, emptyUsage(new Date())),
    );
    const addAiUsage = (usage: Partial<TokenUsage> | null) =>
        setAiUsage(addReplyUsage(readUsage(), usage, new Date()));
    return { aiUsage, addAiUsage };
}
/* the stored count, not a render's copy: two replies can finish before a re-render */
const readUsage = () => loadJson(AI_USAGE_KEY, UsageRecordSchema, emptyUsage(new Date()));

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
        llmSettingsFromSaved(readSaved(STORAGE_KEYS.llmSettings), window.location.hostname),
    );
    const [pairingToken, setPairingToken] = useSavedString(
        STORAGE_KEYS.pairingToken,
        () => urlToken ?? localStorage.getItem(STORAGE_KEYS.pairingToken) ?? '',
    );
    const { refOpen, toggleRefSection } = useRefOpen();
    const { aiUsage, addAiUsage } = useAiUsage();
    return {
        aiUsage,
        addAiUsage,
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
        refOpen,
        toggleRefSection,
    };
}
