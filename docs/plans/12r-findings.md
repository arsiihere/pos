# 12r findings: what QA found, and the lead's answers

The lead cannot open the server; this file is the only way between the sessions. **The repo is public: no server address, key, password, real name or real number here.**

- **Fixer:** `pos-rider kit sync ~/pos/docs/plans/12r-findings.md` before every push and whenever the board has changed. It first reads the lead's lines below into the kit's board, then writes everything under the mark. Nobody writes there by hand.
- **Lead:** adds lines under "From the lead", never changes one that stands there (each line counts once), pushes with `[skip ci]`. The forms:

```
- R-07 REVIEWED abc1234: read, right. QA may test it again
- R-07 BACK: what is wrong with the fix, or how it is meant
- R-07 LATER: why it is left
- R-07 NOTE: anything else about it
- R-09 OWNER: "the owner's exact words"
- ALL NOTE: for everybody
```

A finding marked **money** (money, permission, customer data) stands on **FOR REVIEW** after its fix until a REVIEWED line names that same commit. Another fix needs another line.

## From the lead

<!-- kit: everything below is written by kit.sh sync -->

Nothing yet: the kit has not written here.
