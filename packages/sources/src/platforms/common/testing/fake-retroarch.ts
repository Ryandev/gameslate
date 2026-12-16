import dgram from 'node:dgram';

/*
 * A RetroArch command port for tests: answers VERSION, READ_CORE_MEMORY and READ_CORE_RAM from a
 * RAM buffer as RetroArch 1.22.2 formats them, and can lose, shorten, pad or misplace replies.
 */

export interface FakeRetroArchOptions {
    /** where READ_CORE_MEMORY finds RAM: its first address, or null for a core with no map */
    memoryBase?: number | null;
    /** whether READ_CORE_RAM answers (RetroArch built with achievements) */
    coreRam?: boolean;
    /** READ_CORE_RAM's region size, when it's smaller than RAM (a core reporting less) */
    coreRamBytes?: number;
}

export class FakeRetroArch {
    /** every datagram it was sent, as text */
    readonly received: string[] = [];
    /** the address and port each datagram came from */
    readonly senders: Array<{ address: string; port: number }> = [];
    /** what to do with the reply to the next datagrams, in order: drop it, cut it, pad it */
    readonly faults: Array<'drop' | 'short' | 'oversized' | 'malformed' | 'other-port'> = [];
    /** called before each read is answered, with its place in the run (to change RAM between) */
    beforeRead: ((index: number) => void) | null = null;
    private reads = 0;
    private other: dgram.Socket | null = null;

    private constructor(
        private readonly socket: dgram.Socket,
        readonly ram: Uint8Array,
        private readonly opts: FakeRetroArchOptions,
    ) {
        socket.on('message', (m, from) => this.answer(m.toString('latin1'), from));
    }

    static async start(ram: Uint8Array, opts: FakeRetroArchOptions = {}): Promise<FakeRetroArch> {
        const socket = dgram.createSocket('udp4');
        await new Promise<void>(resolve => socket.bind(0, '127.0.0.1', resolve));
        return new FakeRetroArch(socket, ram, opts);
    }

    get port(): number {
        return this.socket.address().port;
    }

    async stop(): Promise<void> {
        this.other?.close();
        await new Promise<void>(resolve => this.socket.close(() => resolve()));
    }

    private answer(text: string, from: dgram.RemoteInfo): void {
        this.received.push(text);
        this.senders.push({ address: from.address, port: from.port });
        if (text === 'VERSION') return this.reply('1.22.2\n', from);
        const m = /^(READ_CORE_MEMORY|READ_CORE_RAM) ([0-9a-f]+) (\d+)$/.exec(text);
        if (!m?.[1] || !m[2] || !m[3]) return;
        const index = this.reads++;
        this.beforeRead?.(index);
        const command = m[1];
        const address = parseInt(m[2], 16);
        const length = Number(m[3]);
        const head = `${command} ${address.toString(16)}`;
        const found = this.bytesAt(command, address, length);
        if (found === 'silent') return;
        if (found === 'no-map') return this.reply(`${head} -1 no memory map defined\n`, from);
        if (!found) return this.reply(`${head} -1\n`, from);
        this.send(head, found, from);
    }

    /* what RetroArch 1.22.2 finds for a read */
    private bytesAt(
        command: string,
        address: number,
        length: number,
    ): Uint8Array | null | 'no-map' | 'silent' {
        if (command === 'READ_CORE_MEMORY') {
            const base = this.opts.memoryBase === undefined ? 0 : this.opts.memoryBase;
            if (base === null) return 'no-map';
            const offset = address - base;
            /* 1.22.2 clamps READ_CORE_MEMORY to its descriptor */
            return offset >= 0 && offset < this.ram.length
                ? this.ram.slice(offset, Math.min(offset + length, this.ram.length))
                : null;
        }
        if (!(this.opts.coreRam ?? false)) return 'silent';
        /* and doesn't clamp READ_CORE_RAM: past a region it reads on */
        const size = this.opts.coreRamBytes ?? this.ram.length;
        return address < size ? this.ram.slice(address, address + length) : null;
    }

    private send(head: string, found: Uint8Array, from: dgram.RemoteInfo): void {
        let bytes = found;
        const fault = this.faults.shift();
        if (fault === 'drop') return;
        if (fault === 'short') bytes = bytes.slice(0, bytes.length - 1);
        if (fault === 'oversized') bytes = new Uint8Array([...bytes, 0]);
        const hex = [...bytes].map(b => ` ${b.toString(16).toUpperCase().padStart(2, '0')}`);
        const body = fault === 'malformed' ? ' ZZ' : hex.join('');
        if (fault === 'other-port') return this.replyFromOtherPort(`${head}${body}\n`, from);
        this.reply(`${head}${body}\n`, from);
    }

    private reply(text: string, to: dgram.RemoteInfo): void {
        this.socket.send(text, to.port, to.address);
    }

    private replyFromOtherPort(text: string, to: dgram.RemoteInfo): void {
        this.other ??= dgram.createSocket('udp4');
        this.other.send(text, to.port, to.address);
    }
}
