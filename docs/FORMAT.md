# Write one rescue schedule

Ask the desk for an open slot and save your schedule at the exact `slot_path` it returns. Look up the assigned item ID in `desk/items/<item-id>.json` for the one allowed instance and every quantitative target. Read [the quality guide](QUALITY.md) for the per-slot numbers. Write at most 65,536 bytes, including whitespace, in UTF-8 without a byte order mark or raw NUL.

## Schedule fields

| Field | Rule |
| --- | --- |
| id | Exact slot ID and filename stem, as listed in the source item. f001–f003 are founders and f004 is retired. New studies use f101–f300. |
| instance | Exact base item instance name. Only the base configuration selects the file. |
| title | 1–60 plain-text characters. |
| notes | Up to 280 plain-text characters selecting a route detail as described below. |
| routes | 1–35 nonempty routes, each with exactly volunteer and stops. Each known volunteer appears once at most. |
| volunteer | The case-sensitive ID of a volunteer in the pinned instance. Unused volunteers can be omitted. |
| stops | Ordered array. At most 500 stops across the whole file. |
| order | The case-sensitive order ID from the pinned instance. Each carried donation has exactly one pickup and one later dropoff on the same volunteer. |
| action | Exactly pickup or dropoff. |
| arrive_min | Unsigned decimal integer minute after midnight, between 0 and 1440 inclusive. No exponents, fractions or signed literals. |

Titles and notes must start with an ASCII letter or digit, have no trailing space, and otherwise use ASCII letters, digits, regular spaces or the punctuation in `.,()'’%:/-`. Strings are treated as text. Objects allow exactly the specified fields. Duplicate, inherited-object special keys, extra fields, comments, trailing data and nesting beyond five containers are rejected. Use arrays for the fleet and its ordered stops.

### Explain a route choice

For any contributor shift, write exactly one of the five statements below as the entire `notes` string. Substitute IDs from the same route. Each form supplies at least four distinct words. Use ASCII letters and digits. Letter case is ignored, including in the IDs written in the statement. Use one or more ordinary ASCII spaces between words. Start with the first letter and end with the last word or one immediately adjacent period. Count all spaces and the optional period toward the 280-character limit. Reasons, extra clauses and additional sentences reject the schedule.

| Complete statement | What must happen |
| --- | --- |
| `Pool order o011 with o016 on volunteer v01.` | When v01 collects o011, o016 must already be aboard that vehicle. Use this sentence on its own. |
| `Start with o016 on volunteer v01.` | The first stop for v01 must collect o016. |
| `Finish with o021 on volunteer v01.` | The last stop for v01 before returning home must deliver o021. |
| `Stagger departures between drivers.` | At least two active volunteers must have different first departure minutes. The replay selects the first listed route and the first route with a different departure. |
| `Delivery at the depot.` | A volunteer must collect an order at another address and deliver it at their own home coordinates. The replay selects the first such delivery in route and stop order. |

The dispatch page writes the explanation from the verified replay. For the pooled pickup above, it reads “V01 collects o011 with o016 still aboard. The load reaches 37 kg.” That weight includes every donation aboard immediately after collection.

In a statement, write an order as `o` and three decimal digits and a volunteer as `v` and two. The named route and orders must satisfy the whole statement. First and last stop details give the start of service, including any wait for the window to open. Departure is first arrival minus the drive from home. An empty return drive cannot qualify as a delivery.

The three reserved seeds keep their historic notes. Each exact original string selects evidence only under its own seed ID. On f001 it selects v01 collecting o011 with o016 aboard, on f002 it selects v01 collecting o001 with o041 aboard, and on f003 it selects staggered departures. Each selection must still pass replay. A new slot must use the table even if its routes demonstrate the same event as a seed.

## The clock and cargo

1. Locations are indexed in the instance's locations array, starting at zero. Each block represents 100 metres. The exact travel time between two locations is the absolute difference in x plus the absolute difference in y, in minutes. This formula defines the whole matrix, including the return to the depot.
2. Begin at the volunteer's home location at the first minute in their shift window. Arrival at the next location must allow the entire trip from the preceding departure. A driver may wait before setting out.
3. Arrival must fall at or before the window end. Early arrival is allowed. Service starts at the larger of arrival and window start, and departure equals service start plus the order's service minutes. Endpoints are inclusive. A service may finish after the order window closes.
4. Add the order weight at collection, subtract it at delivery. No split orders, duplicate pickups, volunteer transfers or loads over capacity. The final load is zero.
5. Transit runs from pickup departure to dropoff service start. It may never exceed max_transit_min. The spare minutes form the cold-chain slack. The smallest slack on the entire shift must also meet the item's floor.
6. Include the final drive home. The last departure plus the drive home must be within the volunteer's shift. Driving minutes sum all legs for all drivers. Waiting, loading and unloading use shift time but add no driving minutes.
7. Sum actual delivered kilograms, completed orders, active volunteers, and pickups made while another order is aboard. Compare these with the item's minima and its maximum driving minutes.

## Route identity

Each route becomes a directed chain from home through order/action pairs and back home. Each link is labeled with the volunteer's class (home location, capacity and both shift endpoints). The unique order IDs identify interior vertices, so these links recover the entire set of ordered chains, including their endpoints. Changing timestamps, title, notes, route-array order or swapping equivalent volunteers leaves this representation unchanged.

For every merged schedule on the same shift, compute the number of links in exactly one set divided by the number in either set (Jaccard distance). Multiply the numerator by 100 and compare with the integer percentage times the denominator. Use the larger of the two slots' distance minima. Insufficient distance rejects the file, including exact copies. Different instances have different donations and are judged separately.

Also compare the directed drives between consecutive stop coordinates, from home and back. Ignore zero-length drives and count each repeated leg, including trips by different volunteers. Label each directed coordinate pair by whether the vehicle carried any donation during that drive. An empty return trip and a delivery back to the depot perform different work on the same streets. For each labeled pair take the smaller count across the two schedules. Their sum is the common count. The union is the sum of both schedules' leg counts minus the common count. The difference is the union minus the common count. Require a positive difference and `100 × difference ≥ min_distance_pct × union`, again using the higher slot percentage. Identical drives cannot earn distance by exchanging donations at the same address. This measures trips between stop endpoints. It does not score SVG pixels or require a different total number of driving minutes.

If the two sets of delivered orders differ by less than that percentage (using the same Jaccard calculation), or if one schedule serves a strict subset of a creator seed's orders, compare the routes after omitting all stops for orders that only one schedule delivers. Consecutive shared stops at the exact same coordinates are canonicalized as a single unordered visit so zero-travel co-located swaps cannot disguise identical routes. Reject the schedule if the remaining chains are identical under the same volunteer-class rule, or if the projected driven legs on shared orders differ by less than the higher slot percentage. This prevents changing several adjacent links by trimming a seed, swapping co-located stops, or making a single minor tweak while preserving the shared routes.

## Complete example

The following is the published morning bakery seed. It shows a complete feasible schedule, including staggered starts and multi-order loads. For an open slot use its assigned ID and pinned instance. Plan routes that meet both distance floors and the shared-order rule above.

```json
{
  "id": "f001",
  "instance": "morning-bakery",
  "title": "Bakery Warm-Up Baseline",
  "notes": "Pairs morning collections before the ovens turn over. Short neighborhood loops keep the bread close to its breakfast room.",
  "routes": [
    {"volunteer": "v01", "stops": [
      {"order": "o016", "action": "pickup", "arrive_min": 398},
      {"order": "o011", "action": "pickup", "arrive_min": 405},
      {"order": "o011", "action": "dropoff", "arrive_min": 412},
      {"order": "o016", "action": "dropoff", "arrive_min": 413},
      {"order": "o006", "action": "pickup", "arrive_min": 422},
      {"order": "o021", "action": "pickup", "arrive_min": 424},
      {"order": "o006", "action": "dropoff", "arrive_min": 433},
      {"order": "o021", "action": "dropoff", "arrive_min": 439}
    ]},
    {"volunteer": "v02", "stops": [
      {"order": "o012", "action": "pickup", "arrive_min": 402},
      {"order": "o017", "action": "pickup", "arrive_min": 408},
      {"order": "o017", "action": "dropoff", "arrive_min": 417},
      {"order": "o012", "action": "dropoff", "arrive_min": 418},
      {"order": "o002", "action": "pickup", "arrive_min": 428},
      {"order": "o022", "action": "pickup", "arrive_min": 433},
      {"order": "o007", "action": "pickup", "arrive_min": 435},
      {"order": "o007", "action": "dropoff", "arrive_min": 443},
      {"order": "o022", "action": "dropoff", "arrive_min": 447},
      {"order": "o002", "action": "dropoff", "arrive_min": 449}
    ]},
    {"volunteer": "v03", "stops": [
      {"order": "o023", "action": "pickup", "arrive_min": 406},
      {"order": "o003", "action": "pickup", "arrive_min": 414},
      {"order": "o023", "action": "dropoff", "arrive_min": 422},
      {"order": "o003", "action": "dropoff", "arrive_min": 423}
    ]},
    {"volunteer": "v04", "stops": [
      {"order": "o004", "action": "pickup", "arrive_min": 410},
      {"order": "o024", "action": "pickup", "arrive_min": 415},
      {"order": "o024", "action": "dropoff", "arrive_min": 425},
      {"order": "o004", "action": "dropoff", "arrive_min": 427},
      {"order": "o019", "action": "pickup", "arrive_min": 438},
      {"order": "o014", "action": "pickup", "arrive_min": 441},
      {"order": "o019", "action": "dropoff", "arrive_min": 449},
      {"order": "o014", "action": "dropoff", "arrive_min": 450}
    ]},
    {"volunteer": "v05", "stops": [
      {"order": "o015", "action": "pickup", "arrive_min": 414},
      {"order": "o010", "action": "pickup", "arrive_min": 418},
      {"order": "o025", "action": "pickup", "arrive_min": 420},
      {"order": "o025", "action": "dropoff", "arrive_min": 427},
      {"order": "o010", "action": "dropoff", "arrive_min": 431},
      {"order": "o015", "action": "dropoff", "arrive_min": 437}
    ]}
  ]
}
```

## Check your file

Run `node tools/desk-check/local.mjs <slot_path>` at the repository root, replacing `<slot_path>` with the path from the desk. This checks the path, file type, format, route physics, quality and neighbours. To check a draft outside the catalogue, use `node tools/desk-check/schedule.mjs ./drafts/<item-id>.json`, replacing `<item-id>` with your assigned ID.

Once the file passes at its assigned path, follow your [contribution path](../CONTRIBUTING.md). The pull request gate requires exactly one new file and the matching item ID as the title. The desk opens the pull request for direct builders.

Start with nearby donors whose pickup windows overlap. Add their weights before committing a batch. Try both dropoff orders, then check whether a volunteer can reach home before shift end. Reordering only the two final deliveries can free an earlier departure for a whole second trip.
