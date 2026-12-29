import { useState } from 'react';

/** how long a toast stays (the notification area's usual time) */
export const TOAST_MS = 2200;

/** A short message over the panels; a newer message replaces it and isn't cut short by the old timer. */
export function useToast() {
    const [toastMsg, setToastMsg] = useState<string | null>(null);
    const flashToast = (msg: string, ms: number = TOAST_MS) => {
        setToastMsg(msg);
        window.setTimeout(() => setToastMsg(cur => (cur === msg ? null : cur)), ms);
    };
    return { toastMsg, flashToast };
}
