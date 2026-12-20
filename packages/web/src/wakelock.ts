/**
 * Keeps the screen awake on both secure contexts (`navigator.wakeLock`) and plain-HTTP LAN
 * origins, where that API is missing, via a silent 2×2 canvas stream in a muted inline `<video>`.
 */
export class ScreenStayAwake {
    private wakeLock: WakeLockSentinel | null = null;
    private videoEl: HTMLVideoElement | null = null;
    private timer: number | null = null;
    private active = false;

    /** True only while a lock (native or video) is actually held. */
    async enable(): Promise<boolean> {
        if (this.active) return true;
        this.active = true;
        if (await this.requestNativeLock()) return true;
        if (await this.startVideoFallback()) return true;
        /* Neither worked: reset so the next call (e.g. on the first tap) really retries. */
        this.disable();
        return false;
    }

    private async requestNativeLock(): Promise<boolean> {
        if (!('wakeLock' in navigator)) return false;
        try {
            this.wakeLock = await navigator.wakeLock.request('screen');
            return true;
        } catch {
            /* Recovered: refused without a user gesture, or the page is hidden: try the video fallback. */
            return false;
        }
    }

    private async startVideoFallback(): Promise<boolean> {
        const canvas = document.createElement('canvas');
        canvas.width = 2;
        canvas.height = 2;
        if (typeof canvas.captureStream !== 'function') return false;
        const ctx = canvas.getContext('2d');
        let toggle = false;
        /* The frame must change or some browsers treat the stream as idle and let the screen sleep. */
        this.timer = window.setInterval(() => {
            if (!ctx) return;
            toggle = !toggle;
            ctx.fillStyle = toggle ? '#090d16' : '#0a0e17';
            ctx.fillRect(0, 0, 2, 2);
        }, 1000);

        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.setAttribute('playsinline', 'true');
        Object.assign(video.style, {
            position: 'fixed',
            width: '1px',
            height: '1px',
            opacity: '0.01',
            pointerEvents: 'none',
        });
        video.srcObject = canvas.captureStream(1);
        document.body.appendChild(video);
        this.videoEl = video;
        try {
            await video.play();
            return true;
        } catch {
            /* Recovered: autoplay refused before a user gesture; enable() resets and the tap retries. */
            return false;
        }
    }

    disable(): void {
        this.active = false;
        /* release() rejects only if the browser already dropped the lock (tab hidden): nothing to undo. */
        void this.wakeLock?.release().catch(() => undefined);
        this.wakeLock = null;
        if (this.timer !== null) {
            clearInterval(this.timer);
            this.timer = null;
        }
        if (this.videoEl) {
            this.videoEl.pause();
            this.videoEl.srcObject = null;
            this.videoEl.remove();
            this.videoEl = null;
        }
    }
}
