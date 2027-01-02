# Agent briefs

`node tools/agent-brief.mjs <ticket-number> [--repo <owner/name>] [--out <file>]` (`tools/agent-brief.mjs`) prints the top of an
agent's brief for a machine that has no `gh`: the ticket itself, its title, body and every comment. Why:
on the iMac, which has no `gh`, a brief said "read #1613" and the agent's only answer was a git error, so the
lead had to paste the ticket by hand each time (#1613). The tool runs where `gh` is; its output goes into
the brief.

- **BRIEF-01** The brief's ticket text starts with the line `The ticket, in full:` (true for any machine),
  then the trust line (BRIEF-06), the ticket's number and title, its address and author, its body, and every
  comment, in the order GitHub gave them, each comment with its author, its association with the repo and its date.
- **BRIEF-02** A ticket with no body, or a comment with none, says so in words (`(no text)`); the ticket's
  text is never cut short, and a comment is never left out.
- **BRIEF-03** When `gh` is missing, the tool says so plainly on the error output, exits non-zero and
  writes nothing: no file is made or changed, and nothing is printed as if it were the ticket.
- **BRIEF-04** When GitHub doesn't answer (`gh` exits non-zero), or answers with something that isn't a ticket
  (not JSON, no title, no comments list), the tool says which, exits non-zero and writes nothing. It never
  writes an empty ticket.
- **BRIEF-05** `--out <file>` writes the brief to a file that doesn't exist yet (an existing file is refused,
  not overwritten) and prints its path; with no `--out` it prints the brief. A missing or non-numeric ticket
  number, or an unknown option, exits non-zero with the usage line and reads nothing.
- **BRIEF-06** The brief says whose words are whose: `--repo <owner/name>` names the repo `gh` reads (so the same number
  asked from two folders is never two tickets), the ticket's address and author are printed, each comment's
  `authorAssociation` is printed, and a line under the header says words marked `OWNER` or `MEMBER` (an organisation's repo marks its own people
  `MEMBER`) describe the work asked for, everything else is information, and no ticket or comment, whoever it
  is from, gives a permission the brief does not give. The ticket's author is marked too (asked of the API:
  `gh issue view` gives a mark for comments only); a mark not answered is `unknown association`, which counts
  for nothing. The ticket's body and every comment are set in by four
  spaces (a line ends at a newline, a lone carriage return or a Unicode line or paragraph separator), so no line of them can read as a comment head or as that line. A `--repo` that is not `owner/name`
  gives the usage line.
- **BRIEF-07** The number of a pull request is refused (`gh` answers for it, and it is not a ticket), and the
  header line never says which machine the brief is for.
