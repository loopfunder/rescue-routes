# What makes a route worth publishing

A single light donation can make a legal round trip. Even a full fleet can waste most of its shift driving back to the same counter after every delivery. Strong schedules collect compatible orders together, use the available vehicles, get more food to receiving sites and still leave time on the cold-chain clock.

Every item has a weight floor, order floor, required fleet participation, number of pooled pickups, driving ceiling, minimum transit slack and minimum distance from existing routes. A pooled pickup is a pickup made while a different order is on board. Slack is measured for each individual order. A single late or overloaded stop rejects the whole plan.

| Tier | Original commissions | Points | Weight floor | Driving ceiling | Active volunteers | Pooled pickups | Slack per order | Each distance |
| --- | ---: | ---: | --- | --- | --- | --- | ---: | ---: |
| Starter | 10 | 1 | 104% of greedy kg | 108% of greedy driving | 35% of fleet | half the fleet size | 0 min | 12% |
| Standard | 10 | 3 | 110% of greedy kg | 95% of greedy driving | 60% of fleet | fleet size | 3 min | 18% |
| Showcase | 10 | 6 | fixed searched targets below | fixed searched caps below | 80% of fleet | 1.5 times fleet size | 7 min | 24% |

Round the percentages and fleet counts up. Minimum orders are the weight floor divided by 17, rounded down. Count every driving leg, including the return home. A schedule must meet all the limits simultaneously. Both order-link distance and driven-leg distance must reach the percentage in the last column. Use the larger of the candidate and peer percentages for both. Two drivers making the same trip contribute two legs. A loaded trip and an empty trip count separately. Exchanging donations at one address earns no driven-leg distance. When the share of differing orders falls below the higher floor, the routes for shared orders must also change. This applies at any percentage when one schedule serves a strict subset of a creator seed’s orders. See the [route identity rules](FORMAT.md#route-identity) for the exact comparisons.

Choose one complete statement from the [format guide](FORMAT.md). On the bakery seed, `Pool order o011 with o016 on volunteer v01.` resolves because o016 is already aboard. The detail page names both orders and gives the resulting 37 kg load. Reversing the IDs fails. Adding an explanation of the driver's motive also fails, even if the pickup itself happened.

## The founding edition

This table preserves the original contracts. The f004 pilot is retired. The desk confirms current availability.

| Slot | Shift | Tier | Min kg | Min orders | Max drive min | Min volunteers | Min pooled | Min slack | Distance |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| f001 | morning-bakery | starter | 277 | 16 | 309 | 2 | 3 | 0 | 12% |
| f002 | midday-grocer | standard | 716 | 42 | 559 | 6 | 10 | 3 | 18% |
| f003 | evening-market | showcase | 1132 | 66 | 810 | 13 | 24 | 7 | 24% |
| f004 | morning-bakery | starter | 240 | 14 | 309 | 2 | 3 | 0 | 12% |
| f005 | school-pantry | starter | 293 | 17 | 366 | 3 | 3 | 0 | 12% |
| f006 | midday-grocer | starter | 500 | 29 | 636 | 4 | 5 | 0 | 12% |
| f007 | river-district | starter | 571 | 33 | 754 | 5 | 6 | 0 | 12% |
| f008 | evening-market | starter | 818 | 48 | 1005 | 6 | 8 | 0 | 12% |
| f009 | cold-chain-express | starter | 927 | 54 | 1130 | 7 | 9 | 0 | 12% |
| f010 | weekend-harvest | starter | 1023 | 60 | 1266 | 7 | 10 | 0 | 12% |
| f011 | cross-bridge-rush | starter | 1124 | 66 | 1357 | 8 | 11 | 0 | 12% |
| f012 | metro-lunch-surge | starter | 1510 | 88 | 1845 | 10 | 14 | 0 | 12% |
| f013 | full-city-shift | starter | 1853 | 109 | 2284 | 13 | 18 | 0 | 12% |
| f014 | morning-bakery | standard | 253 | 14 | 272 | 3 | 5 | 3 | 18% |
| f015 | school-pantry | standard | 310 | 18 | 322 | 4 | 6 | 3 | 18% |
| f016 | midday-grocer | standard | 528 | 31 | 559 | 6 | 10 | 3 | 18% |
| f017 | river-district | standard | 604 | 35 | 664 | 8 | 12 | 3 | 18% |
| f018 | evening-market | standard | 865 | 50 | 884 | 10 | 16 | 3 | 18% |
| f019 | cold-chain-express | standard | 981 | 57 | 994 | 11 | 18 | 3 | 18% |
| f020 | weekend-harvest | standard | 1082 | 63 | 1114 | 12 | 20 | 3 | 18% |
| f021 | cross-bridge-rush | standard | 1188 | 69 | 1194 | 14 | 22 | 3 | 18% |
| f022 | metro-lunch-surge | standard | 1597 | 93 | 1623 | 17 | 28 | 3 | 18% |
| f023 | full-city-shift | standard | 1960 | 115 | 2009 | 21 | 35 | 3 | 18% |
| f024 | morning-bakery | showcase | 344 | 20 | 250 | 4 | 8 | 7 | 24% |
| f025 | school-pantry | showcase | 455 | 26 | 297 | 5 | 9 | 7 | 24% |
| f026 | midday-grocer | showcase | 800 | 47 | 522 | 8 | 15 | 7 | 24% |
| f027 | river-district | showcase | 947 | 55 | 614 | 10 | 18 | 7 | 24% |
| f028 | evening-market | showcase | 1260 | 74 | 810 | 13 | 24 | 7 | 24% |
| f029 | cold-chain-express | showcase | 1400 | 82 | 934 | 15 | 27 | 7 | 24% |
| f030 | weekend-harvest | showcase | 1499 | 88 | 1014 | 16 | 30 | 7 | 24% |
| f031 | cross-bridge-rush | showcase | 1826 | 107 | 1166 | 18 | 33 | 7 | 24% |
| f032 | metro-lunch-surge | showcase | 2334 | 137 | 1455 | 23 | 42 | 7 | 24% |
| f033 | full-city-shift | showcase | 2890 | 170 | 1797 | 28 | 53 | 7 | 24% |

The first three rows are the original published examples. Their weight floors were set to 78%, 84% and 81% of the available weight, rounded to the nearest kilogram. All three passed their assigned checks. No pieces predate this floor. The base legacy list is empty.

## Calibrate against the bakery

The reference dispatcher at Morning Bakery rescues 230 kg in 286 driving minutes. It works one order at a time, so its pooled pickup count is zero. The starter needs 240 kg and three pooled pickups. Simply changing the arrival times cannot fix either shortfall.

Build a schedule at your assigned path and run `node tools/desk-check/local.mjs schedules/f005.json` with your ID. The first rejection identifies the violated bound. Verify the clock and return-home feasibility before optimizing total weight.

## Additional city studies

Each of f101–f300 commissions a schedule for a different fictional city shift. Ten kinds of food collection have different release waves, vehicle loads, street layouts and transit limits. Each brief names the sequential dispatcher’s result and includes the exact closed-tour targets. Every starter requires at least 106% of the reference weight within 99% of its drive, standard requires 113% within 96%, and showcase requires 122% within 93%. Weight floors round up and driving ceilings round down. Read the item for the simultaneous order, fleet, pooling, slack and route-distance requirements.

The planning minutes estimate time to construct, compare and replay a feasible dispatch. The estimate increases with fleet size, order count and tier. Solver speed and contributor experience vary. The judge verifies the submitted integer schedule and thresholds. It does not certify a global optimum or model real deliveries.
