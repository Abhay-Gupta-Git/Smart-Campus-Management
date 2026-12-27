# CampusOS scheduling
See [Mission 02](MISSION02.md) for changes to buildings, publication, live updates and verification. The following checkpoint is historical.

## Part B checkpoint

See [acceptance evidence and remaining checklist](mission01-part-b-checklist.md). Part B supersedes the earlier UTC cutoffs and manual refresh instructions below. Baseline at 9c1b733 was 17 passing tests and a production build. No remote changes or edits to existing databases were required.

### Operations

1. Configure the backend as described in README. MONGO_URI must point to a replica set with transactions. Configure JWT_SECRET, CLIENT_URL and the frontend API URL for your environment. Run npm ci in the root, frontend and backend for a fresh checkout, then npm run dev at the root. Open the Vite URL, normally http://localhost:5173.
2. Admin Classrooms accepts facilities, opening and closing times, and archive status. Archiving closes the room while preserving references. Reactivating requires setting both active and operational. A building and floor are attributes. Use the board to inspect scheduled use and the seven-day room drawer. Booking requests remain pending until approved. Room availability contains no student identities or reservation purposes.
3. In Classes expand import, create a term and choose teaching days, dates, semester, daily hours, an optional break and excluded dates. Exam days can be excluded like holidays. Different calendars may coexist. Shared resources still conflict. Archive closes a term to imports without rewriting published records. Term snapshots and legacy unbounded weekly records coexist.
4. Optionally define a study group using existing student emails. Reference it as #code in the students column instead of an email list. Each group belongs to one term and identifies a program and department. The same pattern supports practical subgroups. Membership is captured at publication. Use separate unique section labels for multiple meetings of one subject. The configured seat requirement must cover every member.
5. Paste CSV or select a plain CSV file. Save a private draft, compare requirements against another saved input, preview, inspect skipped rows, then explicitly publish assigned rows. Saving, loading, comparing and archiving a draft do not reserve rooms. Published input history includes skipped rows. The Classes calendar is authoritative for what actually published. Imports append new meetings and never overwrite the previous timetable. A preview is transient. The CSV editor supports reordered columns but no quoted fields or Excel files.
6. Faculty and students see assigned or enrolled occurrences only. Faculty can confirm extras for assigned classes directly, or cancel their own extras. Admin can cancel or move dated lectures, record a faculty absence after impact review and use the conflict filter for the selected week. A maintenance block preserves bookings and lectures, notifies affected users and blocks conflicting new assignments. Existing reservations need separate attention. Use the calendar for a single-date repair and the import panel for weekly room replacement.
7. Ctrl+K searches accessible records with a 300 ms debounce and keyboard navigation. Calendar, overview schedule and board use authenticated GETs every 30 seconds while visible, on focus and on return. Local scheduling writes invalidate these views after the response. Background polling is not a push subscription.

### Backend contracts and invariants

All paths are under /api. Standard bearer authentication applies.

|Endpoint|Access and behavior|
|---|---|
|GET /classes/availability?date=YYYY-MM-DD&startTime=HH:mm&endTime=HH:mm|All roles. Daily anonymized periods, status, equipment, gaps and next same-day gap long enough for the interval. Admin also gets daily metrics.|
|GET /rooms/:id/week?date=YYYY-MM-DD|All roles. Seven dates including the anchor. Class labels only for authorized users.|
|GET /classes/calendar?date=YYYY-MM-DD|Admin, faculty and student. Seven dates of scoped events including changes and conflicts. Admin also gets absence records.|
|GET or POST /classes/terms|Admin. List terms, groups and own versions. Create with name, year, semester, start, end, days, holidays, open, close and optional breakStart and breakEnd. Other POST bodies select archive, archiveDraft, load, compare plus csv, term plus csv, or term plus group with program, department, code and emails.|
|POST /classes/allocation|Admin. Optional term and draft IDs alongside CSV. Revalidates ownership and status on publication.|
|POST /classes/:id/occurrences|Admin or assigned faculty. Supply date, kind extra or move, startTime, endTime, duration in minutes and optional building and equipment array. Confirm with returned choice and version. Cancel with kind cancel, date and calendar version. Faculty cannot move regular meetings.|
|POST /classes/:id/absence|Admin. An assigned class identifies the teacher. Pass date, startTime and endTime for impact, then confirm with JSON.stringify(impact). Send cancel with the absence ID to release.|
|POST /rooms/:id/blocks|Admin. Existing impact and confirmation contract now evaluates dated changes and notifies affected members.|

The campus clock uses Asia/Kolkata (UTC+05:30). ISO day arithmetic uses UTC midnight as a date-only representation. Half-open intervals allow adjacency and forbid overnight ranges. Term boundaries are inclusive. A cancellation masks a weekly meeting, while a move or extra supplies the time and room for just that day. Calendar expansion loads rooms, open complaints, applicable classes, absences and approved reservations once per range. No rows are generated for future weeks. One class has at most one meeting per date, matching the attendance key. Recorded attendance prevents changing that date. Existing attendance indexes and published records are preserved.

Alternative search steps by 15 minutes from the requested start. It enforces hours, breaks, absences, overlapping students, faculty, equipment, type, seats and room use. Up to twelve options rank by absolute distance from the current start (or the requested start for extras), original room, preferred building, capacity and room ID. Same-day is the default. Admin moves can include the next seven days with lookAhead set to 7. The search returns up to three choices for each eligible date in date order. Confirmation includes the exact dated choice and class version. The server rechecks both dates and writes a cancellation and replacement in the same transaction. It skips any destination with an existing meeting, explicit exception or attendance record. The weekly allocator uses remaining eligible room counts and greedy seat fit. Every displayed calendar conflict is an actionable violation. No severity ordering or manual acknowledgement state is stored.

MongoDB adds Term, StudyGroup, ScheduleDraft and FacultyBlock collections. CampusClass gains term and studyGroup snapshots, dated changes and a changes.date/changes.room index. Rooms gain opens, closes and archived. Existing documents need no destructive migration. Review schema indexes during deployment if automatic index creation is disabled. Scheduling transactions write the shared faculty, enrolled user and room documents so conflicting commits retry. The server rechecks choices before saving. Notifications and activity records for dated changes commit alongside writes. The existing unique courseCode plus section constraint still spans terms. Preview HMAC keys remain process-local. A restart or a different worker requires previewing again.

Admin daily metrics union overlapping periods per room and category. Scheduled percent divides teaching minutes by inventory count times 1,440. Enrolled seat use divides enrollment-minutes by scheduled seat-minutes. It is not attendance. Maintenance includes full-day operational holds. The filtered board reports teaching, approved reservation and maintenance minutes separately and the first minute of peak concurrent scheduled activities. Faculty workload is the sum of visible uncancelled event durations. Historical calculations use current room metadata.

### Verification

Run from PowerShell at the repository root.

    npm.cmd run build --prefix frontend
    node --test backend/scripts/*.test.js
    $env:CAMPUS_BROWSER='1'
    node --test backend/scripts/allocation.test.js
    Remove-Item Env:CAMPUS_BROWSER

Use Node 24. The browser harness uses the built assets with the default API origin redirected to loopback, an isolated replica set, throwaway credentials and headless Chrome. External fonts are blocked. Set MONGOD and CHROME for non-default executable paths. Test data and temporary profiles live under the system temp directory. Screenshots in docs/screenshots contain fixture data only. No new package dependencies.

### Final test evidence and file inventory

The cross-date repair run passed 23 tests in 6.35 s including prior demo migration coverage. Vite transformed 1,574 modules in 1.26 s. The JavaScript bundle was 366.62 kB (106.79 kB gzip). The browser suite runs separately with Chrome outside the restricted renderer environment. See the verification ledger for scope.

Backend files under backend:
- controllers: allocationController.js, attendanceController.js, blockController.js, bookingController.js, calendarController.js, classController.js, facultyBlockController.js, facultyController.js, roomController.js, roomRecommendationController.js and termController.js.
- models: CampusClass.js, FacultyBlock.js, Room.js, ScheduleDraft.js, StudyGroup.js and Term.js.
- routes: classRoutes.js, dashboardRoutes.js and roomRoutes.js.
- services: allocation.js, calendar.js, daySchedule.js and versionDiff.js. Shared utility utils/scheduleAvailability.js.
- scripts: allocation.test.js, calendar.test.js, calendarScenario.js and scheduleBrowser.js.

Frontend files under frontend/src: Allocation.jsx, App.jsx, Blocks.jsx, CampusSearch.jsx, Schedule.jsx, Terms.jsx and schedule.css. Evidence under docs: MISSION01.md, mission01-part-b-checklist.md and screenshots/*.png. This inventory includes the existing uncommitted Mission 01 foundation. No package or lockfile change.

## Earlier Mission 01 checkpoint
Local main behind origin/main by seven at inspection. Preserve App.jsx, style.css, theme.css and frontend checklist. No remote changes.
JWT role middleware protects class routes. CampusClass owns a weekly meeting with unique courseCode and section, User references for faculty and enrollment, Room references shared with Booking and Complaint. Attendance prevents removal. Existing manual edits lock references but missed seat limits. Recommendations are advisory. Demo migration tests do not exercise publication. Reuse transactions, ActivityLog and Notification. No separate course catalog, group or term model.
## Implemented checkpoint
The working tree moved to merge 9c1b733 during implementation. Review both that baseline and local changes. No migration required. CampusClass adds optional requiredType and requiredEquipment. Room embeds dated blocks with optional cancelledAt. Existing records have no inferred equipment requirements. Buildings and floors remain attributes.

Run npm ci in root, backend and frontend for fresh installs. Follow README for backend environment and a transaction-capable MongoDB replica set. Run npm run dev at root and use http://localhost:5173. Only use disposable data for demonstrations.

1. In admin Classes download the template. Supply existing course codes and new sections. Authoritative course metadata comes from the oldest matching ObjectId. Use faculty and student emails, full English weekday, zero-padded HH:mm campus wall times and integer capacity. Optional equipment and students use pipe separators. Optional type must match exactly. Optional room is a Mongo ID. Plain CSV supports reordered headers, no quoted fields, 100 rows maximum.
2. POST /api/classes/allocation with JSON {csv} for preview. Review skipped rows. Repeat with csv and returned confirmation to publish assigned rows. The server recalculates the plan in a MongoDB transaction. The signature binds user, input and outcome to one process. Restart or another worker requires a fresh preview. Publication writes shared room and user documents for transaction retries, inserts weekly classes, logs and notifications atomically. Duplicate course sections cannot overwrite records. Refresh faculty and enrolled student Classes to see changes.
3. In admin Classrooms choose the room, date and time. POST /api/rooms/:id/blocks with date,startTime,endTime previews affected classes and approved bookings. Repeat with confirm equal to JSON.stringify(impact). The room write serializes with booking approvals and allocation. Existing commitments remain until explicitly handled. Send {cancel:blockId} to lift a block. Only Approved bookings reserve space. Pending approvals are rechecked. Date cutoffs use UTC. Half-open ranges allow adjacency. A future block excludes overlapping weekly assignments on its weekday.
4. In Classes select Move for a class on the current page. POST /api/classes/allocation with {repair:classId} then repeat with confirmation. The replacement excludes the old room and retains the time and enrollment. Review activity and notifications.

The greedy allocator recomputes remaining choices after each assignment, prioritizing the fewest options then CSV order. It chooses the smallest suitable room with ID tie break. Shared students and faculty cannot overlap. This deterministic strategy can miss global solutions. It loads room inventory, relevant classes and future approved bookings. No production performance benchmark yet.

## Verification and remaining scope
Run node --test backend/scripts/*.test.js and npm run build --prefix frontend. The controller integration test starts an isolated MongoDB 8.2 process (override MONGOD for other paths) and leaves a temporary campus-test directory. It covers publication races, competing approvals, repair, interval release, maintenance impact and notifications. Browser and HTTP authorization scenarios remain unverified.

Next implement term and group ownership, persisted drafts, exceptions and cancellation with attendance retention, opening hours, faculty constraints, extra lectures and alternative times. Add inventory management for independent buildings, floors and archiving. Consolidate remaining recommendation and forecast logic, implement maintenance alerts and booking repair, workspace refresh, availability board, calendar, analytics and conflict centre. Complete security and performance review, scalability checks and all 17 browser demonstration steps. No live deployment inspected.
