/*
 * What the gaming PC's move to Mabel is made of (move-pc-to-mabel.mjs, which goes to the PC with this
 * beside it): the disk, the home folder as the steps see it, and the kinds of step. It goes with it.
 */
import fs from 'node:fs';
import path from 'node:path';

/* the settings, the data (maps and added plugins with it), the cache */
export const FOLDERS = ['.config/gameslate', '.local/share/gameslate', '.cache/gameslate'];
/* what is replaced is kept here, with the record a stopped run goes on from */
export const ASIDE = '.local/share/move-to-mabel';
export const RECORD = `${ASIDE}/record.json`;
export const UNFINISHED = `${ASIDE}/unfinished`;

export const mabel = text =>
    text
        .replaceAll('gameslate', 'mabel')
        .replaceAll('GAMESLATE', 'MABEL')
        .replaceAll('GameSlate', 'Mabel');

/** What changes the disk; the tests' stand-in stops at the nth of these. */
export const DISK = {
    mkdir: dir => fs.mkdirSync(dir, { recursive: true, mode: 0o700 }),
    rename: (from, to) => fs.renameSync(from, to),
    link: (to, at) => fs.symlinkSync(to, at),
    unlink: at => fs.unlinkSync(at),
    /* what is written is on the disk before it takes a name anything relies on */
    write: (file, text, mode) => {
        const fd = fs.openSync(file, 'w');
        try {
            fs.writeFileSync(fd, text);
            /* the mode as given, whatever the umask */
            fs.fchmodSync(fd, mode);
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
    },
    copy: (from, to) => {
        fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
        syncFiles(to);
    },
};

/* every file under `at`, or `at` itself, out of the machine's memory and onto its disk */
function syncFiles(at) {
    const stat = fs.lstatSync(at);
    if (stat.isDirectory()) for (const n of fs.readdirSync(at)) syncFiles(path.join(at, n));
    if (!stat.isFile()) return;
    const fd = fs.openSync(at, 'r');
    try {
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
}

/* the home folder as the steps see it: files by their path under it, and the disk's changes */
export function pcAt({ home, disk, systemctl }) {
    const abs = file => path.join(home, file);
    const statOf = file => fs.lstatSync(abs(file), { throwIfNoEntry: false });
    const isThere = file => statOf(file) !== undefined;
    const move = (from, to) => disk.rename(abs(from), abs(to));
    /* a name beside `file`'s that nothing has yet */
    const freeName = (file, end = '') => {
        let n = 1;
        while (isThere(`${file}${n}${end}`)) n++;
        return `${file}${n}${end}`;
    };
    const plain = { home, disk, systemctl, abs, statOf, isThere, move, freeName };
    return {
        ...plain,
        linkAt: file => (statOf(file)?.isSymbolicLink() ? fs.readlinkSync(abs(file)) : null),
        read: file => fs.readFileSync(abs(file), 'utf8'),
        /* whole or not at all: written apart, then moved into place */
        put: (file, text, mode) => {
            disk.write(abs(UNFINISHED), text, mode);
            move(UNFINISHED, file);
        },
        /* the settings folder, wherever it is by now */
        settings: () => (isThere(mabel(FOLDERS[0])) ? mabel(FOLDERS[0]) : FOLDERS[0]),
    };
}

export const asideOf = file => `${ASIDE}/${path.basename(file)}`;

/*
 * A step says what it is, does it and undoes it. Its state is read from the disk each time, so a
 * stopped run needs no notes: 'before', 'after', or else why it is neither, and what to do then.
 */
const AGAIN = 'then run this again';

/* `link`: once moved, a link saying this may stand where it was */
export function movedStep(pc, { what, from, to, link = null }) {
    return {
        what,
        state: () => {
            const old = pc.isThere(from) && (link === null || pc.linkAt(from) !== link);
            if (old && pc.linkAt(from) !== null)
                return `~/${from} is a link → put what it leads to in its place, ${AGAIN}`;
            if (old && pc.isThere(to)) {
                /* since the move, the old one was made again: an old tool or a deploy did it */
                const extra = pc.isThere(RECORD) ? from : to;
                return `~/${from} and ~/${to} are both there → move ~/${extra} away, ${AGAIN}`;
            }
            if (!old && !pc.isThere(to))
                return `~/${from} isn't there → put it back (a deploy of the last GameSlate build may do), ${AGAIN}`;
            return old ? 'before' : 'after';
        },
        go: () => pc.move(from, to),
        back: () => pc.move(to, from),
    };
}

export function linkedStep(pc, { what, at, to }) {
    return {
        what,
        state: () => {
            const link = pc.linkAt(at);
            if (link === to) return 'after';
            /* nothing, or the file itself, before the step above moves it */
            if (link === null) return 'before';
            return `~/${at} is a link to something else → take that link away, ${AGAIN}`;
        },
        go: () => pc.disk.link(to, pc.abs(at)),
        back: () => pc.disk.unlink(pc.abs(at)),
    };
}

/*
 * `make` gives the new text or throws why it can't; `done` knows it when it sees it. `fresh` and
 * `kept` say how to have the file as it was, before the move and since; `mayGo`: the file going
 * away since is as good as done. The way back leaves a file it can't tell, and goes on (`skips`).
 */
export function rewrittenStep(pc, { what, file, make, done, fresh, kept, mayGo = false }) {
    const aside = asideOf(file);
    const back = `${kept}, ${AGAIN}; or --back leaves it as it is`;
    const reasonFor = text => {
        try {
            make(text);
            return null;
        } catch (e) {
            /* Recovered: the reason is the state, and stops the run before anything changes */
            return `~/${file} ${e.message} → ${fresh}, ${AGAIN}`;
        }
    };
    const sinceKept = text => {
        const old = pc.read(aside);
        const reason = text === old ? reasonFor(text) : null;
        if (reason !== null || text === old) return reason ?? 'before';
        try {
            if (done(text, old)) return 'after';
        } catch (e) {
            /* Recovered: as above; it is the kept one that isn't as it should be */
            return `~/${aside}, the old one, ${e.message} → --back leaves ~/${file} as it is`;
        }
        return `~/${file} is neither the old one nor ours → ${back}`;
    };
    return {
        what,
        skips: {
            /* the old one stays beside the others, by a name the next move doesn't stop at */
            leave: () => {
                if (!pc.isThere(aside)) return '';
                const to = pc.freeName(`${aside}.not-put-back-`);
                pc.move(aside, to);
                return `. The old one is ~/${to}`;
            },
        },
        state: () => {
            const isKept = pc.isThere(aside);
            if (mayGo && isKept && !pc.isThere(file)) return 'after';
            if (!pc.statOf(file)?.isFile())
                return `~/${file} isn't there, or isn't a file → ${isKept ? back : `${fresh}, ${AGAIN}`}`;
            const text = pc.read(file);
            return isKept ? sinceKept(text) : (reasonFor(text) ?? 'before');
        },
        go: () => {
            const mode = pc.statOf(file).mode & 0o777;
            const text = pc.read(file);
            if (!pc.isThere(aside)) pc.put(aside, text, mode);
            pc.put(file, make(text), mode);
        },
        back: () => pc.move(aside, file),
    };
}

/* `files`: kept name → where it is while GameSlate has it; the ones not there are none of its */
export function copiedStep(pc, { what, files, needs }) {
    const build = `${ASIDE}/build`;
    /* its name while it is put back: no longer whole, so never taken for a copy */
    const leaving = `${build}-leaving`;
    /* whatever is there now steps aside first: a deploy may have written over it */
    const putBack = () => {
        for (const [name, file] of Object.entries(files)) {
            if (!pc.isThere(`${leaving}/${name}`)) continue;
            if (pc.isThere(file)) pc.move(file, pc.freeName(`${asideOf(name)}.replaced-`));
            pc.move(`${leaving}/${name}`, file);
        }
        pc.move(leaving, pc.freeName(`${build}.put-back-`));
    };
    return {
        what,
        /* a way back stopped here: a move finishes it, then copies afresh */
        isPartway: () => pc.isThere(leaving),
        state: () => {
            if (pc.isThere(build) || pc.isThere(leaving)) return 'after';
            const missing = needs.find(n => !pc.isThere(files[n]));
            if (missing === undefined) return 'before';
            return `~/${files[missing]} isn't there → deploy the last GameSlate build, ${AGAIN}`;
        },
        go: () => {
            if (pc.isThere(leaving)) putBack();
            const part = `${UNFINISHED}-build`;
            /* a stopped run's, which may be of an older build */
            if (pc.isThere(part)) pc.move(part, pc.freeName(`${part}-`));
            pc.disk.mkdir(pc.abs(part));
            for (const [name, file] of Object.entries(files))
                if (pc.isThere(file)) pc.disk.copy(pc.abs(file), pc.abs(`${part}/${name}`));
            pc.move(part, build);
        },
        back: () => {
            if (!pc.isThere(leaving)) pc.move(build, leaving);
            putBack();
        },
    };
}
