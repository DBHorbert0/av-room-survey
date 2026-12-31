# AV room survey, stage one

Static web app: no build step, no server code. Serve this folder over https and open `index.html`.

| Folder | Holds | May import |
|---|---|---|
| `src/model` | Room model, edits, corner solving, units. No interface code | itself |
| `src/calculators` | Display, speaker, microphone and camera math, layouts for an area of any shape (`area.js`), inputs filled from the survey (`survey-calcs.js`), result wording. No interface code. Each file lists its sources | model |
| `src/import` | One reader per scan format | model |
| `src/drawing` | Sheets (plan, elevations, schedule) as a shape list, drawn to SVG and PDF | model |
| `src/files` | A survey as files: JSON, or a zip of JSON plus photos | model, import |
| `src/report` | The survey report (summary, key plan, site items, calculations, dimensions), as the same kind of shape list | model, drawing, calculators |
| `src/sample` | The labeled sample room | model |
| `src/ui` | Screen code, saving files | everything |
| `vendor` | jsPDF 4.2.1, unmodified | |

- Data structure: `DATA-MODEL.md`.
- Tests: `npm test` (Node 22, nothing to install).
- New release: change `VERSION` in `sw.js`. New source file: add it to `FILES` there, or it will be missing offline.
- RoomTrace's own JSON layout: `src/import/roomtrace.js`. It reads walls, doors, windows and openings, and the wall photos inside the file (`jpeg.js` unpacks them). It uses RoomTrace's wall for a photo only when RoomTrace marked it as confirmed.

## Decisions
- An entered length moves the corners. Entered lengths hold, wall directions stay as scanned, and unmeasured walls absorb the difference. Lengths that cannot all fit are reported.
- That applies to scans. In a typed-in room the walls are laid end to end again after each change, and a room that does not close is reported.
- Scanned values show to 1/2", entered values to 1/8". A plus-minus sign marks anything not verified.
- Walls that reach the scanned ceiling (within 6") follow the ceiling height.
- The plan is turned so walls sit square to the page. Up is not north.
- A closet or niche scanned as its own walls counts as part of the room: the outline and floor area go around both. The wall between them is lettered last and seen from the larger side.
- A scan is reported as partial when a stretch of wall over 12" leads nowhere outside the closed part. A wall scanned beyond the room, such as in a hallway, triggers this too.
- Drawings pick the largest standard scale that fits Letter or Tabloid.

- Site items carry a tag that is never shifted when another item is removed, so notes made on site stay right.
- A kind of site item with no entries is "not recorded" until someone ticks "Looked, none found".
- The report is separate from the drawing set and always prints on Letter, portrait.

- Display size starts on the 4/6/8 rule at 6x, because content is rarely known at survey time. It gives the same size as DISCAS basic at 3% text (4x equals 2%, 8x equals 4%). The other methods are in the same list. The 30 degree video view was removed on 2026-12-30.
- The Legrand method (screen diagonal = half the room depth) copies legrandscreencalculator.com, read 2026-12-30. It uses room depth, not the farthest seat.
- Projector lumens = room light x contrast x area / gain / derating (AVIXA), and never under 15 foot-lamberts (Legrand). LED pitch uses the comfortable distance published by Planar and AVIXA. Sources are in `src/calculators/screens.js`.
- Camera and display heights are linked when they share a wall and line up. Above: the display sets the lens height. Below: the lens sets the bottom of the image, and the last height entered wins. Starting values (assumptions): image bottom 40 inches, lens 42 inches when below, 4 inches from lens to image.
- Snapping (`src/model/snap.js`): items line up with other equipment, table centers and the middle of the room, then keep even spacing, then sit in 6 inch steps from the nearest wall. Walls more than about 2 degrees off the longest wall's directions are ignored.
- Calculators and item placement share one plan (`src/ui/workspace.js`, with the list in `plan-panel.js`). Everything starts hidden. Finished changes save at once and Undo covers them, but not what is shown or hidden.
- Areas: attendee and VIP areas are listeners, talkers and viewers. Presenter areas count for ceiling microphones only. Exclusions come out of everything. Without an attendee area the whole room is seating.
- VIP: the automatic layout keeps a speaker within half a coverage radius of the middle, a warning shows when a VIP talker is over 10 ft from a ceiling microphone (the low end of what makers prefer). These are choices, not standards.
- VIP and presenter cameras are added from the Cameras card and aim at their own areas. Until a field of view is entered, it is the narrowest that holds the area, plus a tenth. Starting places are choices: the VIP camera 2 ft beside the room camera, the presenter camera on the wall facing the presenter, 7 ft up. The VIP camera must reach a medium close-up (2' 3" of picture height). The presenter camera must reach a full shot (7 ft) and gets a warning without a medium close-up. Zoom is judged at the farthest spot of the area, fit at the nearest, and digital zoom counts down to 1080p, so 2x for a 4K sensor. Until specs are entered the camera is a generic 12x zoom, 72.5 degrees wide with a 1080p sensor, like the Q-SYS PTZ-12x72. The preview is an illustration, not a sample from a real camera. See `src/calculators/shots.js`.
- Every camera has a preview drawn in the room from the lens's own height and direction, with walls, openings, furniture and the displays in view (`src/drawing/room-view.js`, drawn by the small renderer in `src/drawing/mesh.js`, no libraries). Furniture is plain shapes at its scanned or entered size and place. Someone whose spot falls in a table or a wall is moved beside it. Room cameras show the nearest and farthest seats in view. It shows angle, framing and what is in the way, not light, color or lens distortion.
- Several displays and cameras of each kind (up to 12 each). Displays carry a content letter: the same letter means mirrored, and every viewer needs a good view of at least one display per letter. Further displays start mirrored, side by side with a gap someone sets, none at first (image to image, bezels are not counted), centered as a group. Coverage of several room cameras is counted together; no switching or framing logic of multi-camera systems is modeled.
- Align keeps the first item selected in place, ringed in light blue. A right click on the plan works as Done. Areas of one kind can be combined into one and separated again.
- The plan can be resized on the page by its bottom edge, and by its right edge beside the cards. The size is kept on the device, not in the survey file, and on a phone it is limited so some cards stay in sight.
- One viewing model applies to every display. Coverage is drawn as a cone, 60 degrees to each side, with bands at 4, 6 and 8 times image height at 25% opacity. The farthest viewer still sets the size and is drawn only when asked for.
- Displays can hang from the ceiling or stand on a cart, and cameras can go on any wall, the ceiling, a table or a cart. Starting heights are assumptions: hung image bottom 7 ft or as the ceiling allows, ceiling lens 8 inches below the ceiling, table lens 3' 5", tripod lens 5 ft. Headroom rules (ADA) are not checked yet.
- Displays and cameras can be hidden one by one and grouped. A group is picked and moved as one. Hidden items still count in the results on the cards; the crosses and dots on the plan go by what is showing.
- People (`src/model/people.js`) stand at an exact spot and look at a display, a camera, the audience or each other. A placed VIP or presenter counts as a small area of that kind unless it stands in a drawn one, and cameras can aim at it.
- Furniture can be placed, moved, turned and sized on the plan (`src/model/furniture.js`). Starting sizes are usual ones, not a product's.
- The viewing coverage starts where the image's far edge is within 60 degrees, so it is drawn as two open lines from the ends of the image that cross where the filled part begins.
- Coverage gaps within 1 ft of a wall are not flagged unless this is turned off or changed on the Areas card. An area can have its own distance, and VIP areas start with none. It never changes a size, a count or a distance.
- Ceiling grid: assumed centered with the widest edge tiles until edge tiles are entered or the grid is moved. Once a grid is added, ceiling speakers and microphones, automatic ones included, sit in the middle of a whole tile, or of either half of a 2 x 4 (drawn split). No two share a tile. Snap off allows any place. Roadmap: read the grid and ceiling items from a scan of our own.
- Items placed by hand on the plan replace the automatic layout for that kind, and are stored against the walls like the listening area.
- Ceiling arrays: talkers within 13 ft, mouth to microphone. Shure and Sennheiser allow 16 ft; Sennheiser, Cisco, Biamp and Q-SYS prefer 10 to 13 ft.
- Table microphones: 1.5 m radius to a talker 1 ft back from the edge (Cisco), and at most 8 ft between microphones (Biamp).
- Calculator results are worked out again each time, so they follow corrected dimensions. The survey keeps only the inputs someone changed.

## Assumptions the project plan may settle
- The report's sections, order and wording are a proposal. The real report format is not confirmed.
- Wall lines are inside faces. Thickness is drawn at about 4 3/4" when the scan gives none.
- Paper sizes, title block contents, sheet order, and rounding.
- One survey file holds one room.

## Known limits
- Calculators: the camera view ignores lens distortion and people blocking each other. Flat panels are 16:9, LED brightness and cabinet sizes are not calculated, and view over the heads in front is not checked. The 2016 DISCAS examples were checked, not the 2026 edition. The desktop rule comes from a projector maker. Tables under about 22 inches high get no microphones.
- Speaker and microphone layouts are geometry, not acoustic prediction, and do not avoid lights or ducts.
- Site items show in the report only, not on the plan or elevation drawings.
- Photos are kept in browser storage on the device, which Safari can clear. The saved survey file is the lasting copy.
- A picture taken from inside the app may not also be in the phone's photo library.
- Photos are cut down to 1800 pixels on the long side, and the location stored in them is dropped.
- One "measured on site" tick covers all the lengths of a site item.
- The RoomTrace reader was checked against two real exports. Several rooms and uneven ceilings are untested. RoomTrace's JSON has no furniture or displays; its USDZ adds them (below). The Apple reader was checked against one public sample file only.
- Short wall pieces (under 12") that run out of the room at a corner are left out of a RoomTrace import and listed in the notes. So are short dead-end pieces that lie along a longer wall (within about 1").
- Walls keep the letters and left-to-right direction they got on import. A survey file saved before av-survey-9 from a room with a closet can have walls the wrong way round; import the scan again to correct it.
- Dimension lines on the plan can cross where an angled wall meets a closet from outside.
- Not confirmed on an iPhone or iPad. Tested in Chromium at phone and tablet sizes.
- Curved walls are drawn straight. Door swing is not drawn, because scans do not give it.
- Heights along a sloped or stepped wall top are drawn but not dimensioned.
- Niches and soffits have no item type. Enter a niche as extra walls in a typed-in room, or record it under Other measurement.
- Very short walls can have crowded dimension text on the plan. The schedule always lists every value.
- A RoomTrace USDZ (`src/import/usdz.js`) adds furniture and displays to the room from the same scan's JSON. It cannot open a room on its own. Checked against one real export.
- Scanned chairs are drawn and can be edited, but are not counted as dimensions or listed in the schedule.
