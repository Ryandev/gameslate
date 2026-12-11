import { describe, expect, it } from 'vitest';
import { planPsxAttract, type PsxSample, type PsxWatch } from './psx-attract.js';
import { samplePsxAttract, type PsxHost } from './psx-attract-run.js';

const RA = [
    ['retroarch', '/opt/ra'],
    ['core', '/opt/cores/pcsx_rearmed_libretro.so'],
] as const;
const FPS = 60;
const FRAME_MS = 1000 / FPS;

/**
 * A RetroArch on a fake clock: the game counts its frames into RAM word 0 while it runs, and a
 * watched byte at 0x80000010 that turns to 1 at `flipAt` (a demo's scene change).
 */
class FakeRetroArch implements PsxHost {
    clock = 0;
    paused = false;
    frame = 0;
    private lastTick = 0;
    readonly log: string[] = [];
    /** what the fake gets wrong, for the refusals */
    constructor(
        private readonly faults: {
            ignorePause?: boolean;
            ignoreResume?: boolean;
            runsDuringShot?: boolean;
        } = {},
        private readonly flipAt = Infinity,
    ) {}

    private tick(): void {
        if (!this.paused) this.frame += Math.floor((this.clock - this.lastTick) / FRAME_MS);
        this.lastTick = this.clock - ((this.clock - this.lastTick) % FRAME_MS);
    }
    now = () => this.clock;
    sleep = (ms: number) => {
        this.clock += ms;
        this.tick();
        return Promise.resolve();
    };
    command = (text: string) => {
        this.tick();
        this.log.push(text);
        if (text === 'FRAMEADVANCE' && !this.faults.ignorePause) this.paused = true;
        if (text === 'PAUSE_TOGGLE' && !this.faults.ignoreResume) this.paused = !this.paused;
        return Promise.resolve();
    };
    readRam = () => {
        this.tick();
        const ram = Buffer.alloc(32);
        ram.writeUInt32LE(this.frame, 0);
        ram.writeUInt8(this.frame >= this.flipAt ? 1 : 0, 0x10);
        return ram;
    };
    frozen = <T>(read: () => T) => {
        this.log.push('SIGSTOP');
        try {
            return read();
        } finally {
            this.log.push('SIGCONT');
        }
    };
    peek = (w: PsxWatch) => this.readRam().readUIntLE(w.address - 0x80000000, w.size);
    screenshot = () => {
        if (this.faults.runsDuringShot) this.frame++;
        return Promise.resolve(Buffer.from(`frame ${this.frame}`));
    };
    checkAlive = () => {};
}

async function run(host: FakeRetroArch, flags: Array<[string, string]>, frames = '1800') {
    const samples: PsxSample[] = [];
    const plan = planPsxAttract(frames, new Map([...flags, ...RA]));
    const taken = await samplePsxAttract(plan, {
        host,
        fps: FPS,
        startedAt: 0,
        file: s => samples.push(s),
    });
    return { samples, taken };
}

describe('samplePsxAttract', () => {
    it('samples every n frames, each paused, frozen, shot, and run again', async () => {
        const host = new FakeRetroArch();
        const { samples, taken } = await run(host, [['every', '600']]);
        expect(taken).toBe(3);
        expect(samples.map(s => [s.frame, s.reason])).toEqual([
            [600, 'every'],
            [1200, 'every'],
            [1800, 'every'],
        ]);
        /* the RAM, the screen and the name agree: the game had run that many frames */
        for (const s of samples) {
            const ranFrames = Buffer.from(s.ram).readUInt32LE(0);
            expect(s.screen.toString()).toBe(`frame ${ranFrames}`);
            expect(Math.abs(ranFrames - s.frame)).toBeLessThanOrEqual(4);
        }
        expect(host.log.slice(0, 5)).toEqual([
            'FRAMEADVANCE',
            'SIGSTOP',
            'SIGCONT',
            'PAUSE_TOGGLE',
            'FRAMEADVANCE',
        ]);
        expect(host.paused).toBe(false);
    });

    it('leaves the paused time out of the frames it names', async () => {
        const host = new FakeRetroArch();
        const { samples } = await run(host, [['every', '600']]);
        /* each pause takes time on the clock; the game's own count says no frame was lost to it */
        const last = samples.at(-1);
        expect(host.clock).toBeGreaterThan(30_000 + 200);
        expect(Buffer.from(last?.ram ?? []).readUInt32LE(0)).toBeGreaterThanOrEqual(1800);
        expect(last?.runMs).toBeGreaterThanOrEqual(30_000);
        expect(last?.runMs).toBeLessThan(30_000 + 100);
    });

    it('samples on a watched change, and at the end of a watched run', async () => {
        const host = new FakeRetroArch({}, 450);
        const { samples } = await run(host, [['watch', '0x80000010:1']], '900');
        expect(samples.map(s => s.reason)).toEqual(['watch', 'end']);
        expect(samples[0]?.frame).toBeGreaterThanOrEqual(450);
        expect(samples[0]?.frame).toBeLessThan(460);
        expect(samples[0]?.watched).toEqual({ '0x80000010:1': 1 });
        expect(samples[1]?.frame).toBe(900);
    });

    it("refuses a RetroArch that doesn't pause", async () => {
        await expect(
            run(new FakeRetroArch({ ignorePause: true }), [['every', '600']]),
        ).rejects.toThrow(/didn't pause/);
    });

    it("refuses a RetroArch that doesn't run again", async () => {
        await expect(
            run(new FakeRetroArch({ ignoreResume: true }), [['every', '600']]),
        ).rejects.toThrow(/didn't resume/);
    });

    it('refuses a screen that may not be the RAM it filed', async () => {
        await expect(
            run(new FakeRetroArch({ runsDuringShot: true }), [['every', '600']]),
        ).rejects.toThrow(/aren't one frame/);
    });

    it('names two samples in one frame apart', async () => {
        /* the watched byte turns at frame 600, where --every also samples */
        const host = new FakeRetroArch({}, 600);
        const { samples } = await run(
            host,
            [
                ['every', '600'],
                ['watch', '0x80000010:1'],
            ],
            '1200',
        );
        const frames = samples.map(s => s.frame);
        expect(new Set(frames).size).toBe(frames.length);
        expect(frames).toEqual([...frames].sort((a, b) => a - b));
    });
});
