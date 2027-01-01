import { useEffect } from 'react';
import { describe, expect, it } from 'vitest';
import { render } from './render.js';
import { renderHook } from './renderHook.js';

/* #1261: a test that renders a hook and never unmounts it still has the hook unmounted when the test
 * ends, so a pending render can't land after jsdom is gone. The two tests of a describe run in
 * order: the first leaves a mounted hook behind, the second sees its cleanup ran. */
const cleanups: string[] = [];
const watch = (name: string) => () => {
    useEffect(() => () => void cleanups.push(name), []);
};

describe('renderHook unmounts what a test leaves mounted', () => {
    it('leaves a hook with an effect mounted at the end of the test', () => {
        renderHook(watch('left-mounted'));
        expect(cleanups).not.toContain('left-mounted');
    });
    it('has run that hook’s cleanup once the test was over', () => {
        expect(cleanups).toContain('left-mounted');
    });
    it('still unmounts by hand, once: the end of the test does not unmount it again', () => {
        const { unmount } = renderHook(watch('by-hand'));
        unmount();
        expect(cleanups.filter(c => c === 'by-hand')).toHaveLength(1);
    });
    it('ran by-hand’s cleanup exactly once, after the end of that test', () => {
        expect(cleanups.filter(c => c === 'by-hand')).toHaveLength(1);
    });
});

describe('render (components) unmounts what a test leaves mounted', () => {
    const Watcher = () => {
        useEffect(() => () => void cleanups.push('component-left-mounted'), []);
        return null;
    };
    it('leaves a component with an effect mounted at the end of the test', () => {
        render(<Watcher />);
        expect(cleanups).not.toContain('component-left-mounted');
    });
    it('has run that component’s cleanup once the test was over', () => {
        expect(cleanups).toContain('component-left-mounted');
    });
});
