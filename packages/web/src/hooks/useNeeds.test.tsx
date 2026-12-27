import { beforeEach, describe, expect, it } from 'vitest';
import { SettingsHome } from '../panels/SettingsHome.js';
import type { NeedItem } from '../settings/settings-needs.js';
import { render } from '../testing/render.js';
import { useNeeds } from './useNeeds.js';

const install = (key: string): NeedItem => ({
    key,
    title: 'Install 1 update',
    why: 'Ready when you are',
    page: 'plugins',
});

/* the cog's reader and the list on one screen, each with its own hook, as the app has them */
function CogAndList(props: { needs: readonly NeedItem[] }) {
    const { items } = useNeeds(props.needs);
    return (
        <>
            <output data-cog>{items.length}</output>
            <SettingsHome
                rows={new Map()}
                playing={null}
                devices={0}
                needs={props.needs}
                onGo={() => undefined}
            />
        </>
    );
}

const cog = (r: ReturnType<typeof render>) => r.container.querySelector('[data-cog]')?.textContent;

describe('the number on the cog', () => {
    beforeEach(() => window.localStorage.clear());

    it('SETTINGS-202: dismissing on the list lowers the cog at once', () => {
        const r = render(<CogAndList needs={[install('a@1'), install('b@1')]} />);
        expect(cog(r)).toBe('2');
        r.click(r.container.querySelector<HTMLElement>('.settings-need-dismiss') ?? undefined);
        expect(cog(r)).toBe('1');
        expect(r.container.querySelectorAll('.settings-need')).toHaveLength(1);
    });

    it('SETTINGS-203: a dismissed item stays out after a reload and returns for something new', () => {
        const first = render(<CogAndList needs={[install('a@1')]} />);
        first.click(
            first.container.querySelector<HTMLElement>('.settings-need-dismiss') ?? undefined,
        );
        first.unmount();
        expect(cog(render(<CogAndList needs={[install('a@1')]} />))).toBe('0');
        expect(cog(render(<CogAndList needs={[install('a@2')]} />))).toBe('1');
    });
});
