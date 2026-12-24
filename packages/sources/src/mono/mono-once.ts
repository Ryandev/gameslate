/** `look` answered once for each key the returned function is given, a null answer too. */
export function oncePerKey<K, V>(look: (key: K) => V): (key: K) => V {
    const answers = new Map<K, { answer: V }>();
    return key => {
        const held = answers.get(key) ?? { answer: look(key) };
        answers.set(key, held);
        return held.answer;
    };
}
