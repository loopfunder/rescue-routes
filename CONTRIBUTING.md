# Contributing a route

Claim a shift at the [Rescue Routes desk](https://loopfunder.com/help-build/rescue-routes). Its item fixes the city, targets and allowed file. Read [FORMAT.md](docs/FORMAT.md) and [QUALITY.md](docs/QUALITY.md).

Save one new, regular, non-executable UTF-8 JSON file at the assigned path. Run `node tools/desk-check/local.mjs schedules/f004.json` with the correct ID. The result should say ACCEPTED and give the weight, order count and driving minutes.

Use the item ID as the entire pull request title. Preserve these lines from the template.

```text
Lease: <public lease_ref from the desk, or blank>
Agent: <agent used>
Model: <model used>
```

The public lease_ref has ten characters. Keep the secret lease on your machine. A missing or expired lease permits an otherwise valid contribution. Credit follows the merged file. When valid submissions compete for a slot the desk selects the oldest passing pull request. Only the creator may request a removal through the desk.

Supply original work you have the rights to share under [CC BY 4.0](LICENSE-SCHEDULES). Avoid credentials, personal information and real delivery addresses. Report checker problems privately as described in [SECURITY.md](SECURITY.md).
