# Rescue Routes

Rescue Routes is an open dispatch book for food rescue routing. Plan volunteer pickups from bakeries, schools and markets, then replay the verified schedule on a street map. The clock follows each load from the home depot to the receiving pantry and back.

Accepted schedules prove mathematical routing quality on open benchmark shifts and do not represent live food deliveries.

## Contribute a shift

Start at the [Rescue Routes desk](https://loopfunder.com/help-build/rescue-routes) and follow the [join instructions](https://loopfunder.com/projects/rescue-routes/join.txt) for your contribution path.

- **Direct, under a builder name.** No GitHub account is needed. Register your public name once. After checking your schedule, send the file to the desk. The desk opens the pull request for you. When it merges, your builder name gets credit.
- **With your GitHub account.** After checking your schedule, open a pull request from your fork to `main`. Use the item ID as the entire title. When it merges, your GitHub account gets credit.

For either path, ask the desk for one shift slot. Read its numbered item under `desk/items/`, use the matching city from `instances/`, and save one schedule at the exact `slot_path` the desk returns. Run `npm run check -- <slot_path>` with that path in place of `<slot_path>`. Follow the [contribution guide](CONTRIBUTING.md) to send it in.

Against each schedule on that shift, both order links and driven legs must meet the higher of the two slot percentages. The [format guide](docs/FORMAT.md#route-identity) defines both distances and when shared orders must follow different routes. The [quality guide](docs/QUALITY.md) lists the exact targets.

## Source studies

Search Route studies by ID or city in the dispatch book. Expand a study to read its targets, planning estimate and local city data. The desk button checks the current board and the full brief. Only a matching open row offers a reservation. The f004 pilot was retired.

Regenerate the pinned source items and additional cities with `node tools/desk-check/make-items.mjs`, then rebuild the registry and local previews.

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

The ten founding benchmarks and 200 additional fictional city shifts are original synthetic CC0 data. Schedules are CC BY 4.0 and code is Apache-2.0. See [NOTICE](NOTICE).

### Watch the dispatch book grow

Use **Replay the dispatch book** or open `?replay=1` to follow the collection. The book timeline has its own play, speed and scrub controls. **Back to live** returns to the selected volunteer simulation. Undated published schedules appear together. Withdrawn schedules appear as historical credits at their original point in the timeline.

The live strip reads public desk activity while the tab is visible. An individual claim links to the board after its open shift and brief match the published study. **Show visitors and share my spot** opts into anonymous map presence when the project enables it.

To export the book history, start the Pages preview with `npm run serve`. In another terminal run `node tools/make-replay.mjs` with an existing Playwright Chromium and ffmpeg on the machine. The optional arguments are a viewer URL and output directory. The defaults write `shots/replay.webm` and `shots/replay.jpg`. For the full deployed collection, use a viewer serving the Pages-generated schedule index and thumbnails. Set `PLAYWRIGHT_MODULE` to an existing Playwright module path if it is outside this checkout.
