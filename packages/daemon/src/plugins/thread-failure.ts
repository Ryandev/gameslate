/** A thread of the daemon's could not give an answer: it could not start, it died, it was silent past its limit, or its
 * answer was no answer (PLUGINLOAD-44). It says nothing of the plugin's bytes, so whoever asked must not take it
 * for what the plugin's code said (PLUGINLOAD-46). */
export class ThreadFailure extends Error {
    constructor(words: string) {
        super(words);
        this.name = 'ThreadFailure';
    }
}
