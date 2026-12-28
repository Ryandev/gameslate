import { AwakeClip, needsAwakeClip } from './awake-clip.js';

/**
 * Keeps the screen awake on both secure contexts (`navigator.wakeLock`) and plain-HTTP LAN
 * origins, where that API is missing, via a silent 2×2 canvas stream in a muted inline `<video>`.
 * Never the video where the API is there: Safari refuses the lock until a tap, plays a silent video
 * without one, and doesn't keep the screen on for it (WebKit's `shouldDisableSleep` wants sound), so
 * the video read as held and the tap that would have got the lock never asked (SETTINGS-369).
 * iPads and iPhones before 18.4 are the exception: there the clip with sound counts, and only it
 * (`awake-clip.ts`, SETTINGS-631); the lock is asked for beside it and proves nothing.
 *
 * A browser lets a lock go whenever the page is hidden, so while wanted (`enable` until `disable`)
 * this takes it again when the page returns and when the lock is released in view (SETTINGS-362).
 */
export class ScreenStayAwake {
    private wakeLock: WakeLockSentinel | null = null;
    private videoEl: HTMLVideoElement | null = null;
    private videoPlaying = false;
    private timer: number | null = null;
    private wanted = false;
    private pending: Promise<boolean> | null = null;
    private readonly clip = new AwakeClip(() => this.onChange?.(this.holding()));

    /** `onChange` hears of every change of whether a lock is held. */
    constructor(private readonly onChange?: (held: boolean) => void) {}

    /** True only while a lock (native or video) is actually held. */
    holding(): boolean {
        return needsAwakeClip() ? this.clip.playing() : this.lockHeld() || this.videoPlaying;
    }

    private lockHeld(): boolean {
        return this.wakeLock !== null && !this.wakeLock.released;
    }

    /** Wants the lock from now on; true when one is held now. A refusal is retried by the next call. */
    async enable(): Promise<boolean> {
        if (!this.wanted) {
            this.wanted = true;
            document.addEventListener('visibilitychange', this.onVisibility);
        }
        return this.acquire();
    }

    private readonly onVisibility = () => {
        /* acquire() never rejects: a refusal is false, and onChange hears the result */
        if (this.wanted && document.visibilityState === 'visible') void this.acquire();
    };

    /* One request at a time: a tap and a return to view together must not take two locks. */
    private acquire(): Promise<boolean> {
        if (needsAwakeClip()) return this.playClip();
        this.pending ??= this.takeLock().finally(() => {
            this.pending = null;
        });
        return this.pending;
    }

    /* Not one at a time: each tap must reach play() itself, or a refusal from before it answers it. */
    private async playClip(): Promise<boolean> {
        if ('wakeLock' in navigator && !this.lockHeld()) {
            this.pending ??= this.requestNativeLock().finally(() => {
                this.pending = null;
                if (!this.wanted) this.disable();
            });
        }
        const held = await this.clip.play();
        if (!this.wanted) {
            this.disable();
            return false;
        }
        this.onChange?.(held);
        return held;
    }

    private async takeLock(): Promise<boolean> {
        if (this.holding()) return true;
        const held =
            'wakeLock' in navigator
                ? await this.requestNativeLock()
                : await this.startVideoFallback();
        if (!this.wanted) {
            /* disable() ran while the request was out: let go of what it just got */
            this.disable();
            return false;
        }
        if (!held) this.dropVideo();
        this.onChange?.(this.holding());
        return held;
    }

    private async requestNativeLock(): Promise<boolean> {
        try {
            const sentinel = await navigator.wakeLock.request('screen');
            this.wakeLock = sentinel;
            sentinel.addEventListener('release', () => {
                if (this.wakeLock !== sentinel) return;
                this.wakeLock = null;
                this.onChange?.(this.holding());
                /* acquire() never rejects: a refusal is false, and onChange hears the result */
                if (this.wanted && document.visibilityState !== 'hidden') void this.acquire();
            });
            return true;
        } catch {
            /* Recovered: refused without a user gesture, or the page is hidden: the next tap or view retries. */
            return false;
        }
    }

    private async startVideoFallback(): Promise<boolean> {
        const existing = this.videoEl;
        if (existing) return this.playVideo(existing);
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
        video.addEventListener('pause', () => {
            this.videoPlaying = false;
            this.onChange?.(this.holding());
        });
        document.body.appendChild(video);
        this.videoEl = video;
        return this.playVideo(video);
    }

    private async playVideo(video: HTMLVideoElement): Promise<boolean> {
        try {
            await video.play();
            this.videoPlaying = true;
            return true;
        } catch {
            /* Recovered: autoplay refused before a user gesture; the next tap or view retries. */
            return false;
        }
    }

    private dropVideo(): void {
        this.videoPlaying = false;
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

    disable(): void {
        const wasHeld = this.holding();
        this.wanted = false;
        document.removeEventListener('visibilitychange', this.onVisibility);
        const sentinel = this.wakeLock;
        this.wakeLock = null;
        /* release() rejects only if the browser already dropped the lock (tab hidden): nothing to undo. */
        void sentinel?.release().catch(() => undefined);
        this.dropVideo();
        this.clip.stop();
        if (wasHeld) this.onChange?.(false);
    }
}
