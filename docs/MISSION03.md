# CampusOS 3.0 engineering log
Clean initial tree. Baseline build and 25 tests passed. Isolated Chrome suite passed four tests including nested tests. Captured benchmark-m3before.json using the same fixture as Mission 02. Preserve existing database and branch.

## Run locally

The final production build transformed 1,582 modules in 1.49 s. JS was 399.70 kB (116.18 gzip), CSS 79.17 kB (17.77 gzip). The final Node run passed 29 tests with no skips. The separate Chrome run passed four tests including nested tests. This is combined evidence across browser, HTTP and pure service scenarios. The 30 steps were not performed as a single ordered manual session.

### Demonstration ledger

| Steps | Evidence |
|---|---|
| 1–3 | [Calendar fixture](../backend/scripts/calendarScenario.js) and [product fixture](../backend/scripts/productScenario.js) create buildings, rooms, groups, terms and CSV drafts |
| 4–7 | Baseline and balanced plans compared by HTTP. [Strategy cards](screenshots/strategy-comparison.png) and publication verified in Chrome. The single-row browser fixture ties across strategies. The benchmark includes distinct outcomes |
| 8 | [Natural-language lab search](screenshots/copilot-rooms.png) on January 9, 2030 returns a suitable 26-seat laboratory |
| 9–12 | [Faculty confirmation](screenshots/copilot-confirm.png) for CS Winter followed by [student mobile calendar answer](screenshots/copilot-enrolled.png) showing the 13:00 session on January 28. Browser assertions verify both |
| 13–17 | HTTP maintenance block, disruption metrics, same-day and later-date repairs, resolution on rescan and recipient notifications. [Drag and repair](screenshots/cross-date-repair.png) and [operations review](screenshots/operations-review.png) inspected |
| 18–22 | [What-if view](screenshots/what-if.png) and API growth test. Raising the minimum to 80 seats leaves zero of two assigned. Adding a matching room restores both. Original class count, room availability and draft state checked |
| 23–25 | [Analytics](screenshots/admin-analytics.png), [student planning](screenshots/attendance-plan.png) and [technician prioritization](screenshots/copilot-technician.png). Tests assert urgent before low and exclude unassigned tickets |
| 26–27 | [Provider tests](../backend/scripts/intent.test.js) use mocked loopback responses. Authorization and malformed tool calls tested via HTTP |
| 28–30 | Recovery committed effective January 22, 2031. Verified teaching times on January 8, 15 and 22 and original marks. Unauthorized and duplicate attempts rejected. Browser sessions execute after recovery |

Reviewed screenshots from light and dark sessions and corrected the Copilot heading, selected-strategy emphasis and confirmation context. Room board showed no page overflow at 360, 390, 768, 1024, 1440 and 1920 px. The mobile student checks used 390 px emulation. No physical touch, screen-reader, cross-browser or exhaustive accessibility certification. The parser handles a bounded English vocabulary, single-day queries and simple building names. Missing times may use defaults. Check interpreted details before confirming. Reviews are on demand. No general automation editor, continuous monitoring, autonomous repair or background queue. Simulation works on CSV demand and current inventory. It does not predict future enrollment or measure unmet demand from rejected searches.

### Setup

From the repository root on Windows use Node 24, Chrome and MongoDB 8.2 with a replica set. Keep existing environment files. On a fresh checkout install with npm.cmd ci, npm.cmd ci --prefix backend and npm.cmd ci --prefix frontend. Configure backend/.env from its example with MONGO_URI for the intended replica set, JWT_SECRET with 32 or more random bytes, PORT=5000, CLIENT_URL=http://localhost:5173 and ADMIN_EMAIL. See [initial account and indexes](../README.md) for new databases. No package changes or data backfill required.

Run npm.cmd run dev and open http://localhost:5173. For isolated tests use the default frontend API address. MONGOD and CHROME override executable locations. Test credentials are generated at runtime. Run browser and benchmark modes separately.

~~~powershell
npm.cmd run build --prefix frontend
node --test backend/scripts/*.test.js
node backend/scripts/optimizerBenchmark.js
$env:CAMPUS_BROWSER="1"
node --test backend/scripts/allocation.test.js
Remove-Item Env:CAMPUS_BROWSER
$env:CAMPUS_BENCH="m3atomic"
node --test backend/scripts/allocation.test.js
Remove-Item Env:CAMPUS_BENCH
~~~

The commands refresh screenshots and benchmark artifacts. The historical baseline requires the original code. The test harness starts an isolated local MongoDB process and checks its PID. Dates in the demonstration require the clock to precede January 2030.

## API and authorization

~~~mermaid
flowchart LR
  UI[React role overview] --> Gate[Express bearer authentication]
  Gate --> Parser[Local intent and argument parser]
  Parser -->|Unrecognized input only| Local[Optional loopback Ollama]
  Local --> Registry[Role and tool allowlist]
  Parser --> Registry
  Registry --> Views[Scoped records and dated schedules]
  Registry --> Preview[Occurrence alternatives]
  Preview -->|Explicit user choice| Commit[Revalidate inside transaction]
  Commit --> DB[(Replica set)]
  DB -->|Scoped invalidation| UI
~~~

* POST /api/classes/intelligence accepts text up to 300 characters and an optional classId. Replies include title, items, provider and interpreted parameters. Extra lecture previews return the existing choices and version. Dates use India time. Enter explicit ISO dates and HH:mm intervals to avoid defaults. Examples include “Find a laboratory for 25 students 2030-01-09 between 09:00 and 10:00” and “Extra lecture 2030-01-28 between 13:00 and 15:00”.
* All four roles can query available rooms and request a suggested complaint category. Room results show at most ten smallest eligible rooms. Classify uses keywords to suggest a desk and never creates a ticket. Faculty and students see assigned or enrolled teaching only. Administrators can see campus teaching and room pressure. The calendar response is capped at 30 events on one date.
* Extra lecture requests are available to admins and faculty. Choose a class from up to 50 results, choose a feasible slot and explicitly confirm. Only POST /api/classes/:id/occurrences writes changes. It rechecks teacher authorization, class version, schedule constraints and attendance. Students can request their own attendance summary. GET /api/attendance/summary adds five recent statuses and scheduled unmarked meetings over the next 90 days. The target calculator uses ceil((target × total − 100 × attended)/(100 − target)) below 100%, floored at zero. Late counts as attended.
* Admin and technician maintenance lists rank the oldest 200 open tickets in scope, showing up to ten. Technicians see their assignments only. Severity adds 0/20/40/60, age up to 14 days adds one per day, upcoming lectures add three each capped at 30, equipment adds five. These scores express review priority. They have no probabilistic interpretation.
* POST /api/classes/review takes date and optional notify. Admin only. Checks dated lecture conflicts, approved booking overlaps and up to 100 open high or urgent tickets. OperationsReview stores per-owner, per-date findings, first detection, resolution on rescan and the last 30 executions. The unique owner/date index and recipient/date dedupe key protect repeated alerts. Notification is opt-in per run and only goes to the requesting admin. No recurring daemon, schedule edits or automatic ticket assignments.
* Quick search uses quick=1 on the first page with limit up to four. It skips total counts, projects class labels and restricts name lookups to relevant booking or complaint references. Existing authorization filters remain. Full lists retain pagination.
* POST /api/classes/allocation accepts optional profile and returns candidates, strategy, selected results and confirmation. Reuse the same profile and input on commit. A changed profile invalidates confirmation. Scenario and repair requests exclude profile. Simulation adds building and floor closure using a selected room, and growth with room and capacity. Growth compares baseline, larger groups and larger groups plus one additional matching room. The in-memory copy preserves existing timetable constraints. No publication token is issued for a simulation.

## Providers and safeguards

Local rules work with no inference service. Set CAMPUS_PROVIDER=ollama and CAMPUS_MODEL to an already installed model name in the backend environment to enable an optional local intent suggestion for unrecognized questions. Default model name is llama3.2. Only question text is included with the classification prompt. The server calls loopback port 11434 with a 1,800 ms timeout, eight output tokens and a 16 KiB response cap. Output is limited to five read labels. No model-provided query, code, identity, endpoint or mutation is executed. Failed classification leaves deterministic parsing available and asks for clarification when unsupported. No paid calls, installed model or external API keys are required.

The intelligence endpoint limits parallel work to one request per user and 24 per process. IP rate limits are 90 questions and 20 reviews per minute. Role denials, another teacher's class, unsolicited choice fields, simulated outages and malformed model responses have regression coverage. No live Ollama inference was evaluated. Browser tokens still use local storage. Rate limits and organizer queues are process-local. Review XSS exposure, shared-network rate limits and production proxy behavior before deployment.

## Scheduling and historical data

The baseline assigns the most constrained requirement first, using the smallest eligible room. The bounded portfolio reruns that validator with alternate line ordering and room rankings. The selected profile maximizes assigned rows, minimizes its selected cost and breaks remaining ties on balanced penalty. Baseline explicitly preserves the original plan. Capacity minimizes unused seats. Students and Faculty minimize adjacent cross-building trips against existing assignments. Continuity minimizes room changes for matching sections of the replaced publication. Balanced adds unused seats, 5 per student transition, 15 per faculty transition and 30 per changed room. Adjacent trips approximate weekly patterns with overlapping term dates. They omit pairwise trips between new import rows. Times remain fixed. Duplicate plans are possible and optimality is unproven.

For rollback load a superseded CSV in Classes, save a new draft, select the current publication under Replace and set an effective date. Compare old rows and proposed assignments before publishing. The transaction protects history, rejects affected marks and future exceptions, validates all rows against current resources and notifies recipients. This restores historical requirements under current constraints. Exact former room assignments and group membership can change. Dated repairs show the affected students, day shift, clock change and room change.

Room history records building name and hours, floor label, capacity, relocation, archival and equipment conditions from instrumented edits. Earlier snapshots are applied in reverse order for a selected day. Historical calendar metadata flags when recorded changes were applied. Daily granularity cannot represent multiple intraday states. Older records missing snapshots and past maintenance block cancellations cannot be reconstructed completely. No fabricated prior observations were added.

## Benchmark and evaluation

Windows, Node 24.11.1, MongoDB 8.2.6, local HTTP. Synthetic additions include 10 buildings, 40 floors, 120 rooms, 300 faculty, 6,000 students, 240 groups, 2,400 weekly meetings, 60,000 marks, 600 bookings and 20 maintenance blocks. One warmup and ten measured batches per workload. Nearest-rank p95 and p99 both equal the maximum. The harness asserts successful HTTP statuses. All recorded batches succeeded. Compare [baseline](benchmark-m3before.json) and [atomic booking run](benchmark-m3atomic.json). Intermediate measurements are retained in [initial changes](benchmark-m3after.json), [queue instrumentation](benchmark-m3final.json) and [reference filtering](benchmark-m3tuned.json).

| Workload | Median ms before / after | p95 ms before / after | After batches/s |
|---|---:|---:|---:|
| Availability |17.80 / 18.74|24.90 / 22.35|52.84|
| Admin week |186.01 / 204.80|232.39 / 283.19|4.53|
| Dashboard |23.65 / 24.17|24.65 / 27.41|40.35|
| Six concurrent quick searches |37.19 / 23.31|51.52 / 40.34|40.06|
| Baseline allocation of 20 |38.38 / 46.57|41.08 / 72.11|20.35|
| Extra options |72.00 / 77.64|75.99 / 78.84|12.87|
| Repair |132.77 / 141.33|136.85 / 156.22|6.99|
| Two concurrent booking requests |28.14 / 31.02|46.33 / 48.64|30.40|
| Room pressure |new / 20.19|new / 24.86|47.28|
| Balanced allocation of 20 |new / 189.70|new / 265.90|5.19|

The separate case-insensitive course-name probe examined 2,403 documents and zero keys. Arbitrary substring matching remains expensive. The search improvement comes with smaller class payloads and omitted counts. Booking requests now queue by organizer locally, lock and retrieve the room in one write and commit the booking, activity and recipient notifications atomically. Competing approvals still acquire database locks. Mean queue time 6.18 ms, lock operations 2.37 ms, validation 1.97 ms, transaction 14.69 ms including notification work of 1.62 ms. No retries observed. The paired workload uses the same organizer and different rooms. Booking median remained higher than baseline. Longer repetitions and production traffic would be needed to establish throughput. These are development checkpoints before the final historical projection and browser changes.

[Nine deterministic optimizer workloads](optimizer-results.json) compare identical inputs. Checks cover collisions, seats, holds, equipment and shared users. No checked violation occurred. Allocations matched baseline in all nine. The small case assigned 4/4 and reduced penalty 26 to 6. Dense assigned 24/24 and reduced 66 to 46. Simultaneous 100-row scheduling reduced 218 to 198 in 364.17 ms for the portfolio. Faculty and shared-group collisions admitted one row each. Maintenance admitted three of four. Impossible, undersized and missing-equipment fixtures assigned zero. Zero penalty on an empty plan has no quality significance. The import cap is 100 rows. No durable job system was added. Profile CPU use and isolate larger searches before raising this limit.

Forecasting was withheld. The synthetic booking series repeats an identical hour across only five dates. Attendance is generated as present over one teaching week. Neither supplies enough independent seasons, held-out demand or failure labels. No trained ML model, accuracy claim, MAE or RMSE. Demand heatmaps and pressure counts are descriptive. Complaint classification and maintenance prioritization use explicit heuristics. A future evaluation needs observed requests, refusals, holidays and multiple terms with a chronological holdout against mean and same-weekday baselines.

## File inventory

Working tree relative to 4a8fb01. Includes regenerated browser evidence.

- backend/controllers/allocationController.js
- backend/controllers/bookingController.js
- backend/controllers/buildingController.js
- backend/controllers/calendarController.js
- backend/controllers/classController.js
- backend/controllers/complaintController.js
- backend/controllers/intelligence.js
- backend/controllers/reviewController.js
- backend/controllers/roomController.js
- backend/controllers/rosterController.js
- backend/models/OperationsReview.js
- backend/models/Room.js
- backend/routes/classRoutes.js
- backend/scripts/calendarScenario.js
- backend/scripts/campusBenchmark.js
- backend/scripts/intent.test.js
- backend/scripts/optimizerBenchmark.js
- backend/scripts/productScenario.js
- backend/scripts/scheduleBrowser.js
- backend/services/allocation.js
- backend/services/daySchedule.js
- backend/services/infrastructure.js
- backend/services/intent.js
- backend/services/optimizer.js
- backend/services/simulation.js
- backend/utils/pagination.js
- docs/API.md
- docs/benchmark-m3after.json
- docs/benchmark-m3atomic.json
- docs/benchmark-m3before.json
- docs/benchmark-m3final.json
- docs/benchmark-m3tuned.json
- docs/MISSION03.md
- docs/optimizer-results.json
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
- docs/screenshots/attendance-plan.png
- docs/screenshots/copilot-admin.png
- docs/screenshots/copilot-confirm.png
- docs/screenshots/copilot-enrolled.png
- docs/screenshots/copilot-faculty.png
- docs/screenshots/copilot-rooms.png
- docs/screenshots/copilot-student.png
- docs/screenshots/copilot-technician.png
- docs/screenshots/cross-date-repair.png
- docs/screenshots/explorer-360.png
- docs/screenshots/explorer-768.png
- docs/screenshots/faculty-calendar.png
- docs/screenshots/faculty-overview.png
- docs/screenshots/operations-review.png
- docs/screenshots/room-detail.png
- docs/screenshots/strategy-comparison.png
- docs/screenshots/student-overview.png
- docs/screenshots/technician-overview.png
- docs/screenshots/what-if.png
- frontend/src/Allocation.jsx
- frontend/src/App.jsx
- frontend/src/CampusSearch.jsx
- frontend/src/intelligence.css
- frontend/src/Intelligence.jsx
- frontend/src/Operations.jsx
- frontend/src/Review.jsx
- frontend/src/Roster.jsx
- frontend/src/Schedule.jsx
- frontend/src/Terms.jsx
