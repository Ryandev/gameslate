import { ImageHashes, type ImageSha1 } from '../pack/image-hashes.js';

/** The sha1 every image has under `KnownImageHashes`, and a pin that lists it (SETTINGS-49). */
export const IMAGE_SHA1 = 'a'.repeat(40);

/**
 * Image hashes for a test that is not about hashing: every image is already hashed to
 * `IMAGE_SHA1`, so a build pinned as that image is read at once, with no file to stamp.
 */
export class KnownImageHashes extends ImageHashes {
    constructor() {
        super({ file: null, log: () => {} });
    }

    override sha1Of(): ImageSha1 {
        return { state: 'hashed', sha1: IMAGE_SHA1 };
    }
}
