# Play Pair API Contract

`play-pair-api.yaml` is a vendored snapshot of the canonical contract in
`Jason-skd/play-pair-rev`. The exact source commit is recorded in
`backend-commit.txt`, and `openapi.sha256` protects the snapshot from local edits.

Do not edit the snapshot here. To update it:

1. Check out the intended backend commit.
2. Copy `api/openapi.yaml` to `contracts/play-pair-api.yaml`.
3. Record the commit in `backend-commit.txt`.
4. Update `openapi.sha256`.
5. Run `pnpm api:generate`.
6. Run `pnpm api:check`.
