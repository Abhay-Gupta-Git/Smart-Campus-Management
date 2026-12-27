# CampusOS 2.0 implementation log
Baseline main 9c1b733 with uncommitted Mission 01 changes. All 23 tests passed, production build passed. Preserve original tree, no migrations or production database writes. Benchmark uses the isolated integration harness only.

## Delivery checkpoint

The workspace moved externally to a929951 during the run, including the benchmark harness and initial log. Changes continued on that tree. No dependency or lockfile changes. No deployment, push or database migration. [API details](API.md) and [historical instructions](MISSION01.md) accompany this log.

1. Measured a fresh synthetic campus. Indexed busy resources in memory for each schedule and avoided repeated scans of existing assignments while selecting rooms.
2. Added buildings, floor validation, scoped replacement, daily meetings, substitution, reservation repair, live invalidation and roster editing. Tested concurrent publication and stale writes.
3. Updated the shell, sign-in, navigation, room explorer, timetable interactions, simulation and analytics. Reviewed screenshots. Corrected retained scroll position, inaccessible page search, misleading class edit controls and internal section IDs in the class table.
4. Rebuilt production assets and repeated the Chrome scenario. 25 of 25 Node tests passed with zero skips. The browser-enabled subset passed 4 of 4 including nested tests. Vite 8.3.4 transformed 1,579 modules in 718 ms. JS was 391.97 kB (113.92 gzip), CSS 76.96 kB (17.36 gzip).

## Run from the repository root in PowerShell

On a fresh checkout install with npm.cmd ci, npm.cmd ci --prefix backend and npm.cmd ci --prefix frontend. Use Node 24 and MongoDB with transactions and change streams. Follow [initial setup](../README.md) for replica set initialization. Keep existing configuration. On a new installation copy backend/.env.example to backend/.env and configure MONGO_URI for the intended replica set, a private JWT_SECRET of at least 32 random bytes, ADMIN_EMAIL, PORT=5000 and CLIENT_URL=http://localhost:5173. For a new empty installation run npm.cmd run migrate:integrity-indexes --prefix backend and npm.cmd run setup:admin --prefix backend once. Start with npm.cmd run dev and open http://localhost:5173.

For the isolated demonstration use the default frontend API URL. MONGOD and CHROME can override the Windows MongoDB 8.2 and Chrome executable paths. The harness launches a fresh local replica set and uses temporary accounts. Do not combine browser and benchmark modes.

~~~powershell
npm.cmd run build --prefix frontend
node --test backend/scripts/*.test.js
$env:CAMPUS_BROWSER="1"
node --test backend/scripts/allocation.test.js
Remove-Item Env:CAMPUS_BROWSER
$env:CAMPUS_BENCH="current"
node --test backend/scripts/allocation.test.js
Remove-Item Env:CAMPUS_BENCH
~~~

The browser run refreshes [screenshots](screenshots/). Benchmark mode refreshes the current JSON. Fixtures use 2030 and 2031 teaching dates and will need advancing before those dates pass.

## Architecture and scheduling

~~~mermaid
flowchart LR
  UI[React role portals] -->|Bearer HTTP| API[Express role and ownership checks]
  API --> Read[Calendar and availability projections]
  API --> Plan[Allocation and repair proposals]
  Plan -->|Confirm and revalidate| Tx[MongoDB transaction]
  Tx --> DB[(Replica set)]
  DB --> Read
  DB -->|Change stream| Live[Authenticated invalidations]
  Live -->|Refresh authorized views| UI
~~~

~~~mermaid
erDiagram
  Building ||--o{ Room : contains
  Room ||--o{ Booking : reserves
  Room ||--o{ CampusClass : hosts
  Room ||--o{ Complaint : concerns
  ScheduleDraft ||--o{ CampusClass : publishes
  CampusClass ||--o{ Attendance : records
  User ||--o{ Attendance : receives
  User ||--o{ Booking : requests
  User }o--o{ CampusClass : enrolls
~~~

The diagram describes tracked records. Building embeds numbered floors, hours, access and revision. Legacy rooms can still have only a building name. Rooms carry edit history. A complaint can omit a room. Admin equipment reports and inspection faults affect availability. Ordinary reports remain informational. Verification of a nonblocking report cannot clear an independent equipment fault.

The same dated schedule drives availability, role calendars, attendance checks and demand. Weekly rules expand within teaching dates with exclusions and dated changes. Touching intervals are allowed. Constraints include faculty, enrollment, room hours, equipment, capacity, maintenance and reservations. Allocation chooses the most constrained remaining input first, breaks ties by source line and picks the smallest eligible room then ID. This deterministic heuristic can miss feasible global assignments. Use alternative times or change inputs for rejected rows. Simulation reruns planning against modified inventory in memory.

Publication stores term and group snapshots. Give AM and PM different meeting values to get separate class IDs and independent student/class/date marks. Replacement requires a saved, tracked publication belonging to the same admin and term. Review the entire replacement and effective date. A signed preview is checked again on commit. The old classes end the previous day and retain attendance and successor links. The successor has a distinct internal section key and a display label. Future exceptions or marks in the replaced interval prevent publication. For recovery load earlier CSV into a new draft and preview a replacement of the active version. Recovery preview was tested. A full rollback commit was not exercised.

Drag a future lecture to a later visible day or use the alternatives button. Find slots and confirm a validated proposal. A move records dated exceptions. Substitutes need a matching teaching assignment and availability. Reservation repair proposes same-day alternatives in 15-minute steps within four hours, checks organizer and room requirements and retains previous slots and approval state. Student attendance counts late as attended.

## Demonstration evidence

[Calendar HTTP scenario](../backend/scripts/calendarScenario.js), [product scenario](../backend/scripts/productScenario.js) and [Chrome scenario](../backend/scripts/scheduleBrowser.js) share one isolated dataset. HTTP setup uses signed test identities before real browser login. This is combined coverage in fixture order, not a single 35-step manual session.

| Steps | Action and evidence |
|---|---|
| 1 | Chrome submits [sign-in](screenshots/sign-in.png) for four roles and opens [admin overview](screenshots/admin-overview.png) |
| 2-5 | HTTP creates Winter, Library, two floors and rooms. Invalid floor and occupied archive attempts return 409 |
| 6 | Chrome explores [live inventory](screenshots/admin-rooms.png) and opens [room details](screenshots/room-detail.png) |
| 7-11 | HTTP configures LAB_A and checks enrollment. Chrome saves CSV, shows [allocation preview](screenshots/allocation-preview.png) and confirms publication. Explanation reviewed visually, no exhaustive text assertions |
| 12-13 | HTTP checks enrollment and outsider exclusion. Chrome opens [faculty](screenshots/faculty-calendar.png) and [student](screenshots/student-calendar.png) calendars |
| 14-15 | HTTP switches windows and verifies Closed, Free, Class and Maintenance states |
| 16-18 | Faculty adds an extra. A matching student reservation returns 409 |
| 19-21 | Student files a cosmetic issue. HTTP verifies no closure. Admin previews impacted teaching and bookings and confirms blocks |
| 22-25 | HTTP approves repairs, checks both calendars and stored recipient notifications. Chrome dispatches drag events and confirms [next-day move](screenshots/cross-date-repair.png) |
| 26-27 | Cancellation frees the interval. A formerly rejected booking succeeds |
| 28 | HTTP marks two meetings, verifies substitute access and rejects stale roster edits |
| 29-31 | Two competing replacement commits yield 200 and 409. Original marks, two calendar dates and 120 historical teaching minutes verified |
| 32-33 | Chrome runs [what-if](screenshots/what-if.png). HTTP disables a room hypothetically and verifies class count, draft and room state |
| 34 | Chrome opens [analytics](screenshots/admin-analytics.png). HTTP checks historical marks and student denial |
| 35 | Chrome mobile [student home](screenshots/student-overview.png), calendar and rooms. Desktop [technician](screenshots/technician-overview.png) and faculty use dark theme |

Reviewed the screenshot set visually including sign-in, role pages, resource tables, explorer, drawer, repair and simulation. Explorer had no document overflow at 360, 390, 768, 1024, 1440 and 1920 CSS pixels. Screenshots cover selected themes and viewport combinations. Physical touch, assistive technology, Firefox and Safari remain unverified.

## Performance

[Before](benchmark-baseline.json) and [after](benchmark-current.json) on Windows, Node 24.11.1, MongoDB 8.2.6 over loopback. Added 10 building names, 40 floors, 120 rooms, 300 teachers, 6,000 students, 240 groups, 2,400 weekly meetings, 60,000 marks, 600 bookings and 20 blocks to the fixture. One warmup and ten timed samples per workload. Nearest-rank p95 is the maximum here.

| Request | Median ms before to after | p95 ms before to after |
|---|---:|---:|
| Availability |18.24 to 21.31|21.25 to 44.08|
| Admin week |2665.97 to 204.85|2997.87 to 255.52|
| Dashboard |23.87 to 24.64|25.49 to 29.43|
| Six parallel searches |36.92 to 50.89|53.64 to 82.42|
| 20 allocations |601.72 to 47.35|629.82 to 61.25|
| Extra options |85.22 to 78.68|90.95 to 92.68|
| Repair |137.36 to 147.84|189.82 to 170.02|
| Two parallel booking requests |42.04 to 77.38|48.30 to 93.18|

Calendar and allocation benefited most from removing repeated scans. Booking and search regressed. Profile transaction contention and grouped search queries with longer repeated runs before adding indexes. This small local sample cannot establish production capacity.

## Security and open work

Verified role denials, private calendar filtering, stale proposal rejection, conflicting approvals, duplicate publication protection, roster authorization and recipient-scoped SSE without inbox contents. Streams renew after one minute with polling fallback. JWTs remain in local storage, accessible to injected script. No penetration test or production proxy validation. Review token storage, change stream capacity and rate limits before deployment.

Historical projections cannot reconstruct all prior building hours, faults or legacy metadata. Supersession covers tracked drafts only. Separate meeting IDs remain necessary. Some legacy record views can expose internal labels or count historical assignments. CSV has no quoted fields or spreadsheet parser. Conflict handling lives in calendar filters and repair panels. Drag proposes later dates only. Explorer is schematic. Technician and notification workflows retain existing task and inbox views. No exhaustive interaction audit or accessibility certification. Next work should prioritize full temporal inventory history, recovery commit testing, broader browser coverage and booking latency.

## Changed files

Working tree relative to a929951, plus the benchmark harness already captured in that commit. The gallery also includes unchanged captures.

- backend/controllers/allocationController.js
- backend/controllers/attendanceController.js
- backend/controllers/blockController.js
- backend/controllers/bookingController.js
- backend/controllers/buildingController.js
- backend/controllers/calendarController.js
- backend/controllers/classController.js
- backend/controllers/complaintController.js
- backend/controllers/demandController.js
- backend/controllers/facultyBlockController.js
- backend/controllers/facultyController.js
- backend/controllers/repairController.js
- backend/controllers/roomController.js
- backend/controllers/roomRecommendationController.js
- backend/controllers/rosterController.js
- backend/models/ActivityLog.js
- backend/models/Booking.js
- backend/models/Building.js
- backend/models/CampusClass.js
- backend/models/Complaint.js
- backend/models/Room.js
- backend/models/ScheduleDraft.js
- backend/routes/attendanceRoutes.js
- backend/routes/bookingRoutes.js
- backend/routes/classRoutes.js
- backend/routes/dashboardRoutes.js
- backend/routes/roomRoutes.js
- backend/scripts/allocation.test.js
- backend/scripts/calendarScenario.js
- backend/scripts/campusBenchmark.js
- backend/scripts/productScenario.js
- backend/scripts/scheduleBrowser.js
- backend/server.js
- backend/services/allocation.js
- backend/services/calendar.js
- backend/services/daySchedule.js
- backend/services/live.js
- backend/services/publication.js
- backend/services/roomMaintenanceService.js
- backend/services/simulation.js
- backend/utils/scheduleAvailability.js
- docs/API.md
- docs/benchmark-baseline.json
- docs/benchmark-current.json
- docs/MISSION01.md
- docs/mission01-part-b-checklist.md
- docs/MISSION02.md
- docs/screenshots/admin-activity-history.png
- docs/screenshots/admin-analytics.png
- docs/screenshots/admin-attendance.png
- docs/screenshots/admin-calendar.png
- docs/screenshots/admin-complaints.png
- docs/screenshots/admin-faculty.png
- docs/screenshots/admin-notices.png
- docs/screenshots/admin-overview.png
- docs/screenshots/admin-room-bookings.png
- docs/screenshots/admin-room-recommendations.png
- docs/screenshots/admin-rooms.png
- docs/screenshots/admin-students.png
- docs/screenshots/admin-technicians.png
- docs/screenshots/allocation-preview.png
- docs/screenshots/cross-date-repair.png
- docs/screenshots/explorer-360.png
- docs/screenshots/explorer-768.png
- docs/screenshots/faculty-calendar.png
- docs/screenshots/faculty-overview.png
- docs/screenshots/faculty-rooms.png
- docs/screenshots/room-detail.png
- docs/screenshots/sign-in.png
- docs/screenshots/student-calendar.png
- docs/screenshots/student-overview.png
- docs/screenshots/student-rooms.png
- docs/screenshots/technician-overview.png
- docs/screenshots/technician-rooms.png
- docs/screenshots/what-if.png
- frontend/src/Allocation.jsx
- frontend/src/App.jsx
- frontend/src/Blocks.jsx
- frontend/src/campus.css
- frontend/src/Demand.jsx
- frontend/src/main.jsx
- frontend/src/Operations.jsx
- frontend/src/Roster.jsx
- frontend/src/Schedule.jsx
- frontend/src/Terms.jsx
- frontend/src/useCampus.js
