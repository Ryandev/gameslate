import net from 'node:net';

/*
 * DuckStation's GDB server for tests: on 127.0.0.1, it pauses the game when a client connects
 * and `c` resumes it, answers `m` from a RAM buffer at 0x80000000 with a `+` before each reply
 * (as DuckStation 2026-12 does), and can be told to answer a read wrongly or late.
 */

const KSEG0 = 0x80000000;

export type DuckFault =
    'E00' | 'E01' | 'nak' | 'bad-checksum' | 'short' | 'stop-first' | 'late' | 'junk';

const checksum = (body: string) => {
    let sum = 0;
    for (let i = 0; i < body.length; i++) sum = (sum + body.charCodeAt(i)) & 0xff;
    return sum.toString(16).padStart(2, '0');
};

export class FakeDuckStation {
    /** every packet body it was sent, in order */
    readonly received: string[] = [];
    /** the address each connection came from */
    readonly connections: string[] = [];
    /** whether the game is paused (connecting pauses it, `c` resumes it) */
    paused = false;
    /** what to do with the reply to the next reads, in order */
    readonly faults: DuckFault[] = [];
    /** the most reply text sent and not yet asked past, as a client's in-flight bound sees it */
    maxUnanswered = 0;
    /** called before each read is answered, with its place in the run (to change RAM between) */
    beforeRead: ((index: number) => void) | null = null;
    private reads = 0;
    private readonly late: Array<() => void> = [];
    /* after 'late', every reply waits behind the held one, in order, as a stalled DuckStation's */
    private holding = false;
    private readonly sockets = new Set<net.Socket>();

    private constructor(
        private readonly server: net.Server,
        readonly ram: Uint8Array,
    ) {
        server.on('connection', socket => this.serve(socket));
    }

    static async start(ram: Uint8Array): Promise<FakeDuckStation> {
        const server = net.createServer();
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        return new FakeDuckStation(server, ram);
    }

    get port(): number {
        const address = this.server.address();
        if (!address || typeof address === 'string') throw new Error('not listening');
        return address.port;
    }

    /** Sends the replies held back by 'late', in order, and answers at once again. */
    releaseLate(): void {
        this.holding = false;
        for (const send of this.late.splice(0)) send();
    }

    /** How many clients are connected now. */
    get openConnections(): number {
        return this.sockets.size;
    }

    /** Sends a packet nothing asked for, on every connection. */
    sendUnasked(body: string): void {
        for (const s of this.sockets) s.write(`$${body}#${checksum(body)}`);
    }

    /** Sends a stop notice on every connection, as DuckStation does when the player pauses. */
    playerPauses(): void {
        this.paused = true;
        for (const s of this.sockets) s.write(`$S02#${checksum('S02')}`);
    }

    async stop(): Promise<void> {
        for (const s of this.sockets) s.destroy();
        await new Promise<void>(resolve => this.server.close(() => resolve()));
    }

    private serve(socket: net.Socket): void {
        this.sockets.add(socket);
        socket.on('close', () => this.sockets.delete(socket));
        this.connections.push(socket.remoteAddress ?? '');
        this.paused = true;
        let text = '';
        let unanswered = 0;
        socket.on('data', chunk => {
            text += chunk.toString('latin1');
            for (
                let m = /^\$([^#]*)#[0-9a-f]{2}/.exec(text);
                m;
                m = /^\$([^#]*)#[0-9a-f]{2}/.exec(text)
            ) {
                text = text.slice(m[0].length);
                const body = m[1] ?? '';
                this.received.push(body);
                if (body === 'c') {
                    this.paused = false;
                    socket.write('+');
                    continue;
                }
                const read = /^m([0-9a-f]+),([0-9a-f]+)$/.exec(body);
                if (!read?.[1] || !read[2]) continue;
                const length = parseInt(read[2], 16);
                unanswered += 2 * length + 5;
                this.maxUnanswered = Math.max(this.maxUnanswered, unanswered);
                const answer = () => {
                    unanswered -= 2 * length + 5;
                    this.answer(socket, parseInt(read[1] ?? '', 16), length);
                };
                if (this.faults[0] === 'late') {
                    this.faults.shift();
                    this.holding = true;
                }
                if (this.holding) {
                    this.late.push(answer);
                } else {
                    /* answered after the rest of this chunk is read, as DuckStation answers a
                     * burst within one pump */
                    setImmediate(answer);
                }
            }
        });
    }

    private answer(socket: net.Socket, address: number, length: number): void {
        const index = this.reads++;
        this.beforeRead?.(index);
        const fault = this.faults.shift();
        const offset = address - KSEG0;
        const bytes = this.ram.subarray(offset, offset + length);
        let body = Buffer.from(bytes).toString('hex');
        if (fault === 'E00' || fault === 'E01') body = fault;
        if (fault === 'short') body = body.slice(2);
        if (fault === 'stop-first') socket.write(`$T05#${checksum('T05')}`);
        if (fault === 'nak') return void socket.write('-');
        if (fault === 'junk') return void socket.write('HTTP/1.1 400 Bad Request\r\n');
        const sum = fault === 'bad-checksum' ? '00' : checksum(body);
        socket.write(`+$${body}#${sum}`);
    }
}
