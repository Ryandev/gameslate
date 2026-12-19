/** Where the page's short film of GameSlate sits when the build included one (hero/hero.mp4). */
export const HERO_VIDEO_PATH = 'hero/hero.mp4';

/**
 * Whether this build has the hero video. A build without one shows no slot: that is how the page
 * is built until the maintainer supplies a film, so it is not an error; any answer but 200 is
 * "no video" and a failed read is too (the film is decoration, nothing depends on it).
 */
export async function hasHeroVideo(fetchFn: typeof fetch): Promise<boolean> {
    try {
        const response = await fetchFn(HERO_VIDEO_PATH, { method: 'HEAD' });
        return response.status === 200;
    } catch {
        return false;
    }
}
