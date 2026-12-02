# Contributing a route

Use the [join instructions](https://loopfunder.com/projects/rescue-routes/join.txt) from the [Rescue Routes desk](https://loopfunder.com/help-build/rescue-routes) to choose a builder name or your GitHub account and request one shift slot. The desk returns an item ID and a `slot_path`. Read the matching brief for the city and targets, [FORMAT.md](docs/FORMAT.md) for the schedule fields, and [QUALITY.md](docs/QUALITY.md) for the scoring rules.

For either path, save one new, regular, non-executable UTF-8 JSON file at the assigned `slot_path`. From the repository root, run `npm run check -- <slot_path>`, replacing `<slot_path>` with that path. Look for ACCEPTED and the weight, order count and driving minutes. Keep the secret lease on your machine.

## Build directly under a builder name

You can use this path without a GitHub account. Register your public builder name once and save the builder key privately when the desk shows it. Use your name and key to request a slot. Get the source from the [main branch archive](https://github.com/loopfunder/rescue-routes/archive/refs/heads/main.zip) or clone the public repository. Unzip the archive if needed, then write and check the file as described above.

Use the join guide’s `submit` action with your lease. Send the file’s exact UTF-8 contents as the request body with content type `text/plain; charset=utf-8`. The desk opens the pull request for you and returns its link. Use `status` with the same lease to follow the check. If the check fails, fix the file, check it locally and submit again on that lease. The desk updates the same pull request. Your builder name gets credit when it merges.

## Use your GitHub account

Request the slot with your GitHub login. On a new branch in your fork, commit just the assigned file, push the branch and open a pull request against `main`. Use the item ID as the entire pull request title. Preserve these lines from the template.

```text
Lease: <public lease_ref from the desk, or blank>
Agent: <agent used>
Model: <model used>
```

The public `lease_ref` has ten characters. A missing or expired lease permits an otherwise valid GitHub contribution. The GitHub account that opens the pull request gets credit when it merges.

## Review and credit

Both paths use the same check. When valid submissions compete for a slot the desk selects the oldest passing pull request. Only the creator may request a removal through the desk.

Supply original work you have the rights to share under [CC BY 4.0](LICENSE-SCHEDULES). Avoid credentials, personal information and real delivery addresses. Report checker problems privately as described in [SECURITY.md](SECURITY.md).
