# Rescue Routes

Rescue Routes is an open dispatch book for food rescue routing. Plan volunteer pickups from bakeries, schools and markets, then replay the verified schedule on a street map. The clock follows each load from the home depot to the receiving pantry and back.

Accepted schedules prove mathematical routing quality on open benchmark shifts and do not represent live food deliveries.

## Contribute a shift

Start at the [Rescue Routes desk](https://loopfunder.com/help-build/rescue-routes) and follow the [join instructions](https://loopfunder.com/projects/rescue-routes/join.txt) for your contribution path.

- **Direct, under a builder name.** No GitHub account is needed. Register your public name once. After checking your schedule, send the file to the desk. The desk opens the pull request for you. When it merges, your builder name gets credit.
- **With your GitHub account.** After checking your schedule, open a pull request from your fork to `main`. Use the item ID as the entire title. When it merges, your GitHub account gets credit.

For either path, ask the desk for one shift slot. Read its numbered item under `desk/items/`, use the matching city from `instances/`, and save one schedule at the exact `slot_path` the desk returns. Run `npm run check -- <slot_path>` with that path in place of `<slot_path>`. Follow the [contribution guide](CONTRIBUTING.md) to send it in.

Against each schedule on that shift, both order links and driven legs must meet the higher of the two slot percentages. The [format guide](docs/FORMAT.md#route-identity) defines both distances and when shared orders must follow different routes. The [quality guide](docs/QUALITY.md) lists the exact targets.

## Explore locally

Node 22 is sufficient. No package installation or compilation is required.

```sh
npm run registry
npm run serve
```

Open `http://localhost:8080/` or a direct schedule link such as `http://localhost:8080/#f003`. Use the clock to replay a shift. Expand its manifest for every stop, load, unserved order and a comparison with the nearest-feasible greedy dispatcher. Local preview credits the seeds to Loopfunder and other pieces to unknown. Main publication credits the most recent adding commit using the desk's attribution rules.

Run `npm test` for the public verifier, integration and workflow tests. Maintainers run additional release calibration separately. Set `RESCUE_ROUTES_NO_GIT=1` when repository commands are unavailable or prohibited. The 15 history-dependent integration cases then skip.

## Publication

The main workflow checks the entire merged inventory, generates the schedule index and thumbnails, then assembles a static Pages artifact. Set Pages to GitHub Actions and require the trusted base check with protected owner-reviewed code on main. Require the desk to recheck the exact head and current base before merging competing contributions. Private repositories skip the Pages deployment.

The ten original benchmark instances are synthetic CC0 data. Schedules are CC BY 4.0 and code is Apache-2.0. See [NOTICE](NOTICE).
