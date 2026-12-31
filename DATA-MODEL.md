# Survey file, `avsurvey.survey` version 1

One JSON file per room. With photos, the app saves a .zip holding `survey.json` and a `photos` folder; it opens that zip, a JSON file alone, or the unpacked files picked together. Meters and radians. RoomPlan's frame: x right, y up, z toward the viewer, floor at y = 0. Plan points are `[x, z]`.

**Read final geometry from `resolveRoom(survey)` in `src/model/resolve.js`, not from this file.** The file holds what was scanned and typed. `resolveRoom` applies the entered values.

## Dimension
```json
{ "scanned": 8.555, "override": 8.572, "verified": true }
```
Value used: `override` if set, else `scanned`. The scanned number is never changed. `verified` means a person confirmed the value in use. Address one as `walls/<id>/width` with `getDim` and `setDim`.

## Survey
| Field | Content |
|---|---|
| `schema`, `schemaVersion`, `id`, `createdAt`, `updatedAt` | File identity |
| `info` | roomName, client, site, floor, surveyedBy, surveyDate, notes |
| `source` | `kind` (sample, manual, import), label, file, `turnedBy` (rotation applied on import), importNotes |
| `room.ceilingHeight` | Dimension |
| `room.walls[]` | below |
| `room.openings[]` | below |
| `room.objects[]` | id, kind, label, `position` (center), `axis`, Dimensions width, depth, height, `placed`, `from`, `turned` (from av-survey-22, below) |
| `room.measurements[]` | id, label, `value` (Dimension) |
| `pins[]` | Site items, below |
| `noneFound[]` | Optional. Kinds of site item someone looked for and did not find |
| `calcs` | Optional. Calculator settings, below |
| `photos[]` | id, what it shows (`pinId` or `wallId`; neither: the room in general), caption, width and height in pixels, takenAt. The picture is the separate file `photos/<id>.jpg` |

**Wall:** id, label (A, B, C clockwise), `position` (center `[x,y,z]`), `axis` (unit `[x,z]`, left to right **seen from inside**), Dimensions `width` (length) and `height`, `thickness` (drawing only), confidence, curved, `topProfile` (outline of an uneven wall as `[from left corner, up from base]`, or null), `assumed` (added to close a gap). A wall `height` with both values null follows the ceiling.

**Opening:** id, `kind` (door, window, opening), label, `wallId`, Dimensions `offset` (left corner of the wall to the left edge, seen from inside), `sill`, `width`, `height`.

**Typed-in rooms:** `room.chain` lists wall ids end to end, left to right seen from inside. After a length changes, every wall is laid out again from the first one, so positions always follow the lengths. Scans have no `chain`: their corners are solved from the scanned positions. `span` on a wall added to a scan is the gap it was drawn across. Files saved without `chain` are repaired when opened.

## What `resolveRoom` returns
- `walls[]`: id, label, `a` and `b` (corners, left to right), `u` (direction), `out` (unit vector away from the room), length, height, base, thickness, profile, followsCeiling, divider (floor on both sides), `openings[]` with x0, x1, sill, head, width, height
- `objects[]`: center, axis, bottom, width, depth, height
- `closed`, `floorArea` (null if open), `ceilingHeight`, `bounds`, `loops`, `warnings[]`
- `edges[]`: outline and column lines only. Test whether a point is in the room against these, not `walls`, which can include a wall between the room and its closet

## Pins (site items)
id, `kind` (see `pin-kinds.js`), label (tag such as P1, never reused while a higher one exists), `place` (wall, floor, ceiling, room), `wallId` (null for room), details, followUp, and three Dimensions whose values may both be null when not measured: `along` (from the wall's left corner, seen from inside), `away` (from the wall face into the room; floor and ceiling only), `height` (above the floor).

Read positions from `resolvePins(survey, resolvedRoom)` in `pins.js`: point = `a + u * along - out * away`, so a pin moves with corrected walls.

## Calculator settings
`calcs.zones`: areas drawn, each `{ id, type, shape, points, radius?, name? }`. `type` is attendee, presenter, vip or exclude; `shape` is rect, square, circle (`points` holds the center) or free. Points are stored against the walls as scanned. Read them from `resolveRoom().zones`, which moves them with corrected walls and adds an `outline`. Files with the older `calcs.area` open as one attendee area. `calcs.ceiling`: `{ tile, turned, edge }`, see `src/model/ceiling.js`; absent when there is no grid. `calcs.extra`: displays and cameras added, such as display2, camera2, vipcam, vipcam2 or prescam (`src/model/kinds.js`), with their inputs under the same names. `calcs.display`, `speakers`, `arrays`, `table`, `camera`: only the inputs someone changed, named and checked in `src/model/calc-inputs.js`. `calcs.placed`: items placed by hand, as lists of `[x, z]` points under `speakers`, `arrays`, `table` and `far` (the farthest viewer); read them from `resolveRoom().placed`. `calcs.shown`: what the plan shows, nothing at first. `calcs.report`: the calculators to print, and `plan` for the equipment plan. Results are not stored; get them from `runCalc(survey, room, kind)`.

## Adding a scan format
A reader is `{ name, find(json), read(part) }` in `src/import`. `read` returns plain meters (see the comment on `buildSurvey`). Openings need a center. `buildSurvey` handles rotation, left-to-right order, lettering and floor level.

Furniture from a second file of the same scan goes through `addScanObjects` in `survey.js`. It turns items by `source.turnedBy`, takes the floor from walls both files share, and refuses unless at least two shared walls sit within 5 cm of their stored positions. Items already in the room, matched by id, are left alone.

More about several displays, cameras and areas (from av-survey-17):

- A display's `content` is a letter, A to F, left out for A. Displays with the same letter are mirrored. A viewer is served when at least one display of every letter in use gives them a good view.
- An added camera's `aim` is an area id or `all`. Left out, VIP or presenter areas are shared among the cameras in order.
- A zone with `shape: "group"` is several areas combined: `parts` lists `{ shape, n, radius? }`, where `n` is how many of `points` belong to that part, in order.
- Farthest viewers are `far`, `far2` and so on, matching display, display2.

From av-survey-19:

- `calcs.view`: the viewing model for every display (`method`, `ratio`, `elementHeightPct`, `verticalPixels`, `desktopIn`). Older files had these on each display; the first one's are moved here on opening.
- `mount` on a display (wall, ceiling, cart) or camera (above, below, wall, ceiling, table, cart). Away from the walls the point is in `calcs.placed` under the item's name and `facing` is degrees clockwise from the top of the plan. Calculators get a stand-in wall for it (`src/model/mounts.js`).
- `calcs.hidden`: display and camera names, `fov:<camera>` for a camera's view, `cover:<display>` for one display's coverage, `cover` for all of it. `calcs.shown` can hold `heat:A` or `heat:all` for a heatmap, and `calcs.view.gap` is the gap between displays. `calcs.groups`: `[{ id, kinds }]`.
- `calcs.buffer`: `{ on, size }`, 1 ft and on when left out. `resolveRoom().buffer` is 0 when off. A zone can have a `buffer` of its own in meters, 0 for none. Without one a VIP area has none and the others follow the setting. It only changes which gaps in coverage are flagged, never a size or a distance.

From av-survey-22:

- `calcs.people`: `[{ id, type, point, look?, standing? }]`. `type` is vip, presenter or attendee, `point` is stored against the walls as scanned. `look` is `camera`, a display or camera name, or the id of another person; left out, presenters look at the audience and everyone else at the nearest display. `standing` is only kept when it differs from the usual (presenters stand). A camera's `aim` can be a person's id.
- Furniture added by hand is in `room.objects` with `placed: true`. Scanned furniture that was moved keeps its scanned `{ position, axis }` in `from`, and `turned` when it was also turned.
