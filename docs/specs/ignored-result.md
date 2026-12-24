# A dropped result

The maintainer, 2026-12-22 (#235, part 6): a call whose result is dropped is reported by the lint
rule `gameslate/no-ignored-result` (`tools/eslint-plugin-gameslate.mjs`), so a returned failure
isn't lost. Decided: every `void f()` drop carries a comment on the line above saying why the
result is safe to ignore, as `catch-recovers` asks of a `catch`, and a `void` with no comment is reported (a warning
under the lint caps, which only go down). Why: a Result that is returned, not thrown (RESULT-, part 4), is only as good as the
caller's reading of it.

- **IGNORED-01** A call statement whose result is a value (a Result, a string, a new array) is
  reported; a call whose result is nothing, or a promise (`no-floating-promises` reports those), or
  only ever one or the other (`void | Promise<void>`), is not. Known gap: a call dropped inside
  `c && f();` or `c ? f() : g();` is not reported.
- **IGNORED-02** A `void f()` drop with a comment on the line above it, saying why the result is
  safe to ignore, is accepted.
- **IGNORED-03** A `void f()` drop with no such comment is reported: none at all, an empty one, one
  cut off by a blank line, or only the trailing comment of the statement before. It is reported
  wherever it stands: a statement, an arrow function's body (`() => void f()`), after `&&`, or of a
  choice of calls (`void (c ? f() : g())`); the comment goes on the line above the `void`.
- **IGNORED-04** The calls whose result nobody needs are allowed by the receiver's type, as
  declared by Node or the platform: an emitter's `on`, `once`, `off` and the rest, a response's or
  stream's `writeHead`, `end`, `destroy` and `setHeader`, a Buffer's `write*` (`writeUInt8` and Node's `writeUint8` alike), a Map's or Set's
  `delete`, and the like. A method of our own with the same name, or a class of ours named like
  Node's, is still reported; the exception is a method of ours declared to return `this`, which
  hands back the receiver it was given, as the emitter's do, and is allowed.
- **IGNORED-05** `mkdir` and `mkdirSync` are allowed where Node's `fs` types declare them, not by
  name on any receiver: our own `store.mkdir()` that answers a Result is still reported.
