import { AWAKE_CLIP } from './awake-clip-data.js';

/**
 * iOS and iPadOS before 18.4: from a Home Screen icon they grant the screen lock and let the screen
 * sleep all the same (https://bugs.webkit.org/show_bug.cgi?id=254545). The version can't be read: an
 * iPad says it's a Mac, and an icon's page may name none. So: `standalone` is only iOS's and iPadOS's,
 * and `cookieStore` came with Safari 18.4. Can go when nobody has a device from before it.
 */
export const needsAwakeClip = (): boolean =>
    'standalone' in navigator && !('cookieStore' in window);

/**
 * Keeps the screen on by playing a silent video. What makes Safari count it (WebKit's
 * `HTMLMediaElement::shouldDisableSleep`): a sound track, not muted, volume up, and no `loop`, so it
 * is sent back to the start before it ends. Sound needs a tap, so `play` runs inside one.
 */
export class AwakeClip {
    private video: HTMLVideoElement | null = null;
    private running = false;

    constructor(private readonly onChange: () => void) {}

    playing(): boolean {
        return this.running;
    }

    async play(): Promise<boolean> {
        const video = (this.video ??= this.create());
        mixWithOtherSound();
        try {
            await video.play();
        } catch {
            /* Recovered: refused before a tap, or stopped meanwhile: the next tap or view retries. */
            return false;
        }
        this.running = this.video === video && !video.paused;
        return this.running;
    }

    stop(): void {
        const video = this.video;
        this.video = null;
        this.running = false;
        video?.pause();
        video?.remove();
    }

    private create(): HTMLVideoElement {
        const video = document.createElement('video');
        video.src = AWAKE_CLIP;
        video.title = 'Keeping the screen awake';
        video.playsInline = true;
        video.setAttribute('playsinline', '');
        video.setAttribute('aria-hidden', 'true');
        Object.assign(video.style, {
            position: 'fixed',
            width: '1px',
            height: '1px',
            opacity: '0.01',
            pointerEvents: 'none',
        });
        video.addEventListener('timeupdate', () => {
            if (video.currentTime > video.duration / 2) video.currentTime = 0;
        });
        video.addEventListener('pause', () => {
            if (this.video !== video) return;
            this.running = false;
            this.onChange();
        });
        document.body.appendChild(video);
        return video;
    }
}

/* 'ambient' plays beside the player's music; Safari's own choice for a video would stop it */
function mixWithOtherSound(): void {
    const session: unknown = Reflect.get(navigator, 'audioSession');
    if (typeof session === 'object' && session !== null) Reflect.set(session, 'type', 'ambient');
}
