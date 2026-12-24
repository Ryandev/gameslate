# The security audit record

#338: nothing said when a full security audit last ran. `docs/security-audits.md` is the record;
the skill is `.claude/skills/security-audit/SKILL.md`.

- **SECREC-01** `docs/security-audits.md` has one table row per full audit, each starting with an
  ISO date, in date order, none after today, each with its findings and where its fixes are
  written (neither cell empty). The rows for 2026-12-12 and 2026-12-19 are there, and the
  paragraph that starts "Cadence: " is still there. The test holds exactly these; it does not
  check that the findings or commits named are true.
- _SECREC-02 (not built: editing the skill was not permitted in this session) The security-audit
  skill tells the auditor to add a row to `docs/security-audits.md` for the run._
- _SECREC-03 (not built: the maintainer has not chosen how often) A full audit runs at a stated
  cadence, and the record says what it is and when the next is due._
