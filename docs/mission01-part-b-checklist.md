# Mission 01B verification ledger

See [Mission 02](MISSION02.md) for subsequent implementation and evidence.

Baseline at local main 9c1b733 matched the previous working tree including untracked controllers and UI. No new merge observed during the work. Reproduced 17 tests in 4.42 seconds and Vite production build in 1.46 seconds. Local test configuration used MongoDB 8.2 single-node replica set, Node 24 and headless Chrome 159. No production database was opened.

## Acceptance steps
Evidence comes from several runs of the isolated scenario. This is not one recorded 32-step browser pass.

|Steps|Evidence|
|---|---|
|1|HTTP created a term. Browser selected that term.|
|2|Partial. Building and floor created as room attributes, no independent building entity.|
|3–4|HTTP created three Science labs on floor 2 and verified closed and open intervals on the board. Three earlier fixture rooms had different equipment. Chrome added a seventh room, observed the board refresh, and found it through global search.|
|5–10|HTTP configured a group, referenced an assigned teacher, checked a draft remained isolated, previewed and published. Chrome entered CSV in the editor, saved, reviewed ready count and confirmed publication. File chooser and human evaluation of ranking were not tested.|
|11–15|HTTP and Chrome exercised faculty and student calendars. HTTP checked dated statuses and Chrome changed date and time and opened a room drawer.|
|16–21|HTTP tested options, competing confirmation, room occupancy, rejected conflicting reservation and subsequent release. Chrome faculty confirmed and cancelled an extra.|
|22–26|Chrome scheduled maintenance for the new room. HTTP previewed impact, committed maintenance, checked same-time proposal, reduced replacement capacity, selected and confirmed an alternative time.|
|27–28|HTTP asserted both role calendars. Database assertions checked both recipients and notification counts. Bell interaction not tested.|
|29–32|HTTP cancelled a later weekly occurrence, checked retained changes, free interval, teaching minutes and rejected attendance. HTTP recorded attendance on the moved date, corrected that record in place and confirmed a later cancellation was rejected. Historical attendance migration and full dashboard reconciliation remain unverified.|

## Final run

23 of 23 tests passed. Production build succeeded. The separate Chrome run passed all four role sessions, including mobile room filtering and clearing filters, desktop and mobile room drawers and seven-day schedule expansion. Five sequential authenticated requests to the six-room availability endpoint averaged 13.62 ms in the final loopback run before the additional browser-created room. This includes HTTP and database time on the test machine.

Chrome also confirmed an admin move from 29 to 30 January and verified the replacement on the destination calendar.

Screenshots: [cross-date repair](screenshots/cross-date-repair.png), [admin calendar](screenshots/admin-calendar.png), [allocation](screenshots/allocation-preview.png), [admin rooms](screenshots/admin-rooms.png), [drawer](screenshots/room-detail.png), [faculty schedule](screenshots/faculty-calendar.png), [faculty rooms](screenshots/faculty-rooms.png), [student calendar](screenshots/student-calendar.png), [student rooms](screenshots/student-rooms.png), [technician rooms](screenshots/technician-rooms.png).

## Additional evidence

- HTTP verified that technician room schedules omit course labels, student class responses exclude other students, and an unassigned faculty account cannot request extras.
- Admin absence preview identified one affected lecture. The interval blocked alternative times until 12:00. The conflict appeared in the calendar and removing the absence succeeded. Faculty direct writes were forbidden.
- Weekly view loads date-scoped rows with five range queries and a faculty name lookup. A week uses one inventory load instead of seven. The board still reads every room and the week still loads all relevant classes before role projection. These measurements do not demonstrate capacity at university scale.
- Headless browser smoke tests use real login forms, DOM events, responsive viewport emulation and the compiled Vite frontend. They do not simulate a complete keyboard-only or touch accessibility audit.

## Remaining checklist
- [ ] Independent building and floor lifecycle, program and course catalog, editable membership with reallocation review.
- [ ] Multiple meetings of the same section on one day with occurrence-level attendance keys. Preserve old index until migration has been tested.
- [ ] Full timetable supersession and comparison of published assignments, replacement history, distributed preview signatures.
- [x] Cross-date repair within the next seven days. HTTP verified a faculty absence on 22 January 2030, rejection of an occupied destination, a single winning concurrent confirmation, both recipient calendars and the unaffected meeting on 29 January.
- [ ] Substitute faculty, reservation repair and conflict acknowledgement history.
- [ ] Explore scale beyond six-room fixtures and verify historical reporting under changes to room capacity and operating hours.
- [ ] Browser test room editing, issue lifecycle, notification bell, attendance corrections, reconnection and accessible touch navigation.
- [ ] Reconcile older dashboard summaries and forecasts with the occurrence-based views.
