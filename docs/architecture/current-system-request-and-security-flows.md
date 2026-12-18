# LabFix current request and security flows

Audit snapshot: Stage 3 Part 5 student complaint reopening. This describes the checked-in application source and local development defaults. It does not infer a production host, proxy, TLS terminator, browser policy, or database state.

## Scope and architecture

The browser is a React/Vite application. Its API client defaults to `http://localhost:3000/api/v1` and sends cookies with `credentials: 'include'`. The API is an Express application. MongoDB/Mongoose stores `User` and `Complaint` records. Authentication is a signed JWT in an HttpOnly cookie; the backend loads the current user on each authenticated request, so role and active-account checks use current database values rather than JWT role claims. The complaint record stores the student owner, current technician, workflow status, review/resolution data, and append-only activity entries. Reopening reuses that complaint document, clears its current technician, and appends the request and later admin decisions to the same history.

Development startup is `npm.cmd --prefix server run dev` and `npm.cmd --prefix client run dev`. The server loads `server/.env` through dotenv before importing the app, then validates the JWT and CSRF secrets and starts listening before its three initial database connection attempts (5-second server selection timeout per attempt, 2-second then 4-second delays). The health route can therefore report `connecting` while those attempts run. Environment values and credentials are deliberately not reproduced here.

```mermaid
flowchart LR
  B[Browser: React app] -->|HTTP fetch; credentials include| C[Configured client origin]
  C -->|CORS allows exact configured origin| A[Express API /api/v1]
  A -->|Mongoose queries and atomic updates| M[(MongoDB)]
  B -. auth cookie: JWT .-> A
  B -. CSRF cookie + X-CSRF-Token on writes .-> A
```

The dotted arrows show browser-supplied request credentials, not a separate backend network hop. The browser sends the cookies to the API; the API validates them. No direct browser-to-MongoDB path exists. CORS controls whether browsers may read cross-origin responses; it is not the authorization mechanism.

Complaint lifecycle data travels through the same path for reopening: the student sends only an explanation; the API derives the owner/actor from the authenticated database-backed session and conditionally updates the existing complaint; the admin reads the full historical record and submits an explicit decision; assignment writes a new current technician only after approval. Activity actor names are loaded from User records for safe presentation, while the authorization boundary always uses current owner/current-assignee fields, not activity history.

## Global middleware and authentication contract

`server/src/app.js` applies middleware in this order before mounting any API router:

1. Credentialed CORS permits the single parsed `CLIENT_ORIGIN` (default `http://localhost:5173`), methods GET/POST/PUT/PATCH/DELETE/OPTIONS, and `Content-Type` plus `X-CSRF-Token` headers. Wildcard origin is rejected at startup.
2. `express.json()` parses JSON bodies.
3. `protectStateChangingRequests` applies to POST, PUT, PATCH, and DELETE. It requires an exact configured `Origin`, then a matching CSRF cookie and `X-CSRF-Token` header, each a valid signed, unexpired token. Comparison is timing-safe. GET is intentionally exempt. Browser preflight OPTIONS is handled by CORS before this guard.
4. Versioned routers are mounted: health, auth, student complaints, admin, technician.
5. Unknown paths return JSON 404. Central error handling reports malformed JSON and Mongoose validation/cast errors as 400, recognized database failures as generic 503 `database_unavailable`, and other errors as generic 500 while logging only an error name/code.

`server/src/server.js` validates independently generated secrets before app import. JWTs use HS256, issuer and audience checks, subject/issued-at/expiry claims, and a one-hour lifetime. The authentication cookie is HttpOnly, path-wide and one hour; the CSRF cookie is HttpOnly and 15 minutes. In development cookies use SameSite=Lax and no Secure flag; production switches to SameSite=None and Secure for cross-site client/API deployment. The CSRF token is also returned in JSON for in-memory use by the client. Cookie domain is not widened.

Authentication reads only the `labfix_auth` cookie. It verifies the JWT, queries the User by subject and selects current ID/name/email/role/active state, rejects missing or inactive accounts, and maps legacy `user` role to `student`. Role middleware then compares the current role. It returns generic 401 for absent/invalid/expired token or unavailable account; recognized database failures become generic 503. The backend does not trust role or active status from browser state.

Logout is intentionally not an authenticated endpoint and does not need a database. It still passes the global Origin/CSRF guard, clears current and legacy cookies, then returns 204. JWTs are not stored in a server-side session/revocation list; a copied token may remain cryptographically valid until expiry, although normal browser logout removes its cookie. This is a lifecycle limitation, not a new Part 4 behavior.

## Endpoint inventory

Every state-changing endpoint below has the global exact-Origin and CSRF checks. Every GET is exempt from CSRF but still has its listed authentication and authorization controls. Invalid/unauthorized access is intentionally scoped to generic or not-found responses where applicable. API responses use safe serializers; raw Mongoose documents are not returned.

| Method and path | Purpose | Authentication and authorization | Database and validation | Rate limit / returned data |
|---|---|---|---|---|
| GET `/api/v1/health` | Process and DB readiness | Public | No DB query; reflects Mongoose ready state | No route limiter; process/database status only |
| GET `/api/v1/auth/csrf` | Issue CSRF token/cookie | Public | No DB; token signed and time-limited | No route limiter; token and expiry |
| POST `/api/v1/auth/register` | Create student account | Public | DB required; only name/email/password; validated, email normalized, password hashed; role forced to student | 5/15 min; safe user and cookies |
| POST `/api/v1/auth/login` | Authenticate account | Public | DB required; email/password validation; bcrypt verification including dummy hash for missing user; legacy account normalization/migration | 30/IP and 15 min plus five failed credentials per normalized email/IP; safe user and refreshed auth/CSRF cookies |
| POST `/api/v1/auth/logout` | Clear cookies | No JWT required | No DB; global Origin/CSRF required | No route limiter; 204 |
| GET `/api/v1/auth/me` | Restore current session | JWT cookie; any active role | DB required; current User lookup | No route limiter; safe user |
| POST `/api/v1/complaints` | Create student complaint | Active student | DB required; strict complaint body validation; owner set from auth; workflow starts at pending review | 20/15 min; safe complaint |
| GET `/api/v1/complaints/mine` | Student complaint list/counts | Active student | DB required; query validation; owner-scoped queries | No route limiter; summaries and counts |
| GET `/api/v1/complaints/:id` | Student complaint detail | Active student | DB required; ID validation and owner-scoped lookup | No route limiter; safe detail and activity |
| PATCH `/api/v1/complaints/:id` | Edit eligible complaint | Active student | DB required; ID/body validation; owner lookup; atomic owner/status/version update | No route limiter; safe updated complaint |
| POST `/api/v1/complaints/:id/cancellation` | Request cancellation | Active student | DB required; ID/body validation; owner lookup; workflow and atomic versioned update | No route limiter; safe updated complaint |
| POST `/api/v1/complaints/:id/reopen-requests` | Request reopening of a resolved complaint | Active student and authenticated owner | Global Origin/CSRF; 30/15 min; DB ready; JWT/current user; student role; ID and owner-scoped lookup; strict explanation-only body, 5–1000 chars; atomic update matching ID, owner, `resolved`, and `__v`, setting `reopen_requested`, clearing current technician, appending actor/time/explanation, incrementing version | Safe updated student complaint and full activity history |
| GET `/api/v1/admin/complaints` | Admin complaint queue | Active admin | DB required; validated filters/page; safe projection | 120/15 min; page and counts |
| GET `/api/v1/admin/users` | Admin user directory | Active admin | DB required; role/status/search/page validation; safe fields only | 120/15 min; user page/counts |
| GET `/api/v1/admin/complaints/:id` | Admin complaint detail | Active admin | DB required; ID validation and lookup | 120/15 min; safe complaint/activity |
| POST `/api/v1/admin/complaints/:id/decision` | Approve/reject initial review or approve/reject reopening (`approve_reopen`, `reject_reopen`) | Active admin | Global Origin/CSRF; 200/15 min; DB ready; JWT/current user; admin role; ID validation and complaint load; strict decision/reason validation; workflow state plus atomic ID/status/`__v` update and activity append | Safe updated complaint; rejection requires a 5–1000 character reason |
| PUT `/api/v1/admin/complaints/:id/assignment` | Assign/reassign technician | Active admin | DB required; ID, current complaint, active technician target, body and current-state validation | 200/15 min; safe updated complaint |
| PATCH `/api/v1/admin/complaints/:id/priority` | Change priority | Active admin | DB required; ID, body and current-state validation | 200/15 min; safe updated complaint |
| GET `/api/v1/admin/technicians` | Assignment candidate list | Active admin | DB required; safe active technician projection | 120/15 min; list |
| POST `/api/v1/admin/technicians` | Create technician account | Active admin | DB required; strict input allowlist, email/password/name validation and hashing | 5/15 min; safe user |
| GET `/api/v1/technician/complaints` | Current technician work queue | Active technician | DB required; validated page/status/category/priority; query scoped to authenticated current assignee | 120/15 min; summaries/counts |
| GET `/api/v1/technician/complaints/:id` | Assigned complaint detail | Active technician | DB required; ID validation and current-assignee scoped lookup | 120/15 min; safe detail/activity |
| POST `/api/v1/technician/complaints/:id/start` | Start assigned work | Active technician and current assignee | DB required; ID and empty-body allowlist; atomic current-assignee/status/version update | 60/15 min; safe updated complaint |
| POST `/api/v1/technician/complaints/:id/notes` | Append repair note | Active technician and current assignee | DB required; ID and note allowlist/length; only in-progress state; atomic append/version update | 60/15 min; safe updated complaint |
| POST `/api/v1/technician/complaints/:id/resolve` | Record resolution and resolve | Active technician and current assignee | DB required; ID and summary allowlist/length; only in-progress state; atomic resolution/activity/version update | 60/15 min; safe updated complaint |

All rate limits use express-rate-limit's default memory store, so counters are process-local and reset on process restart. Login uses a broad 30-submission/IP/15-minute limiter plus a five-confirmed-failure limiter per normalized email/IP/15 minutes; successful login clears the failure counter. Registration remains five/IP/15 minutes. Student reopening has a separate 30/IP/15-minute limiter. Admin decisions use the existing 200/IP/15-minute write limiter. GET endpoints are not universally rate-limited: student reads and auth session/CSRF reads currently have no route-specific limiter. Technician routes have separate 120-read and 60-write per 15-minute limits. Rate limiting is an abuse/throttling control, not an authorization boundary.

## Complaint lifecycle and role permissions

The implemented lifecycle is:

```mermaid
stateDiagram-v2
  [*] --> pending_review: student submits
  pending_review --> approved: admin approves
  pending_review --> rejected: admin rejects
  approved --> assigned: admin assigns active technician
  assigned --> in_progress: current technician starts work
  in_progress --> resolved: current technician records resolution
  resolved --> reopen_requested: owner requests reopening with explanation; current assignment cleared
  reopen_requested --> approved: admin approves reopening
  reopen_requested --> resolved: admin rejects reopening with reason
```

`currentTechnicianId` represents only the active assignee. Assignment and reassignment activity records retain historical technician IDs and timestamps for audit/presentation. Reopening clears the active field in the same atomic update as the status change and activity append. Historical assignment entries never authorize a technician. After approval, the complaint is unassigned (`approved`) until the admin uses the existing assignment route; that assignment adds a new `assignment` event and restores access only to the selected active technician.

| Role | Reopening-related permissions |
|---|---|
| Student | Read own complaint and history; request reopening only while it is `resolved`, with an explanation. Cannot choose status or actor. |
| Technician | Read/write only while `currentTechnicianId` equals their current account. No route exists for requesting or deciding reopening. Clearing the field revokes old assignment access. |
| Admin | Read complete complaint/history; approve or reject only a `reopen_requested` complaint. Approval leaves it unassigned; assignment is a separate action available in `approved`. |

## Request flows

### A. Startup and database readiness

```mermaid
sequenceDiagram
  participant N as Node process
  participant E as dotenv and environment
  participant A as Express app
  participant M as Mongoose/MongoDB
  N->>E: Load server/.env
  N->>E: Validate JWT and CSRF configuration
  N->>A: Import app and validate config
  N->>A: Listen on configured port
  N->>M: Connect attempt (selection timeout 5s)
  alt attempt fails before third
    N->>M: Retry after 2s, then 4s
  else connected or exhausted
    M-->>N: readyState connected or disconnected
  end
```

Health reports `connecting` for Mongoose ready state 2, `connected` for 1, and `disconnected` for 0/3. The API starts accepting requests while connection retries happen. Database-required routes return 503 when not connected. An unknown database or network/authentication failure is determined by the underlying Mongoose/MongoDB error; health does not expose that detail.

### B. Browser session restoration

```mermaid
sequenceDiagram
  participant B as AuthProvider
  participant A as API
  participant M as MongoDB
  B->>A: GET /auth/csrf (credentials include)
  A-->>B: CSRF JSON token and HttpOnly cookie
  B->>A: GET /auth/me (credentials include)
  A->>M: Find current user for verified JWT subject
  alt valid active user
    M-->>A: Current user
    A-->>B: Safe user identity
  else no/invalid/expired JWT
    A-->>B: 401; frontend becomes anonymous
  else DB failure
    A-->>B: 503; frontend state is unavailable
  end
```

### C. Register or log in

```mermaid
sequenceDiagram
  participant B as Auth page/AuthProvider
  participant G as Global API middleware
  participant R as Auth route
  participant M as MongoDB
  B->>G: POST register/login + JSON + Origin + CSRF cookie/header
  G->>G: CORS, JSON parse, exact Origin, valid matching CSRF
  G->>R: Continue
  R->>R: Rate limit, database readiness, field validation
  R->>M: Find/create or verify current account
  M-->>R: Account result
  R->>R: Sign one-hour JWT; issue new CSRF token
  R-->>B: Safe user JSON + HttpOnly cookies
```

Registration always creates a student. Technician creation is a separate admin-only route. Login validates current account status and password; it does not disclose whether a specific email exists.

### D. Logout

```mermaid
sequenceDiagram
  participant B as AuthProvider
  participant G as Global API middleware
  participant R as POST /auth/logout
  B->>G: POST + Origin + CSRF cookie/header
  G->>G: Validate exact Origin and signed matching CSRF
  G->>R: Continue (no JWT/database check)
  R-->>B: 204 and clear auth/CSRF/legacy cookies
  B->>B: Clear in-memory user and CSRF state
```

### E. Student complaint creation

```mermaid
sequenceDiagram
  participant B as Student page
  participant G as Global API middleware
  participant R as Student complaint route
  participant M as MongoDB
  B->>G: POST /complaints + credentials + CSRF
  G->>R: CORS, JSON, Origin/CSRF checks pass
  R->>R: Create rate limit, DB ready, JWT/current user, student role
  R->>R: Validate fields and workflow
  R->>M: Create with authenticated student as owner
  M-->>B: Safe complaint response
```

### F. Student list, detail, edit, cancellation

```mermaid
sequenceDiagram
  participant B as Student page
  participant G as Global API middleware
  participant R as Student route
  participant M as MongoDB
  B->>G: GET list/detail or PATCH edit / POST cancellation
  G->>R: CORS and JSON; CSRF guard only for writes
  R->>R: DB ready, authenticate current user, require student
  R->>R: Validate query/ID; scope by studentId for item routes
  R->>M: Read or versioned state update
  M-->>B: Safe summaries/detail/update or generic 404/409
```

### G. Admin review and assignment

```mermaid
sequenceDiagram
  participant B as Admin dashboard
  participant G as Global API middleware
  participant R as Admin route
  participant M as MongoDB
  B->>G: GET queue/detail or POST decision / PUT assignment / PATCH priority
  G->>R: Global CORS/JSON; write Origin/CSRF checks
  R->>R: Rate limit, DB ready, current JWT user, admin role
  R->>R: Validate request and load complaint/target as needed
  R->>M: Atomic update using expected status/version; append activity
  M-->>B: Safe response or generic conflict/not-found
```

### H. Admin user directory and technician creation

```mermaid
sequenceDiagram
  participant B as Admin pages
  participant G as Global API middleware
  participant R as Admin route
  participant M as MongoDB
  B->>G: GET users/technicians or POST create technician
  G->>R: CORS/JSON; POST additionally requires Origin and CSRF
  R->>R: Read/write limit, DB ready, current user, admin role
  R->>R: Validate filters or strict creation fields
  R->>M: Safe projected query or hash password and create technician
  M-->>B: Safe directory/candidate/user representation
```

### I. Technician assigned queue and detail

```mermaid
sequenceDiagram
  participant B as Technician dashboard
  participant G as Global API middleware
  participant R as Technician route
  participant M as MongoDB
  B->>G: GET /technician/complaints[/:id]
  G->>R: CORS/JSON; GET has no CSRF requirement
  R->>R: Read limiter, DB ready, authenticate current user, require technician
  R->>M: Query by currentTechnicianId (and validated filters/ID)
  M-->>B: Safe current-assignee summaries or detail
```

### J. Technician start work, note and resolve

```mermaid
sequenceDiagram
  participant B as Technician workbench
  participant G as Global API middleware
  participant R as Technician route
  participant M as MongoDB
  B->>G: POST start, notes, or resolve + Origin/CSRF
  G->>R: Global CORS, JSON and signed matching Origin/CSRF checks
  R->>R: Write limit, DB ready, current user, technician role, valid ID
  R->>M: Find complaint scoped to currentTechnicianId
  R->>R: Validate operation body and allowed state transition
  R->>M: Atomic update filtered by ID, assignee, expected status and __v
  alt update matches
    M-->>B: New safe detail with appended actor/time activity
  else reassigned, stale or invalid state
    M-->>B: 404 if no longer assigned; otherwise 409 conflict
  end
```

The preliminary scoped read protects non-disclosure. The write query independently repeats the current assignee, expected state, and version predicates. Concurrent requests therefore cannot both apply the same transition. Notes and resolution are appended; previous activity records are not overwritten. Technician serializers omit student account identity and password/authentication fields.

### L. Student requests complaint reopening

```mermaid
sequenceDiagram
  participant B as Student complaint detail
  participant G as Global Express middleware
  participant R as POST /complaints/:id/reopen-requests
  participant M as MongoDB
  B->>G: POST explanation + JWT cookie + Origin + CSRF cookie/header
  G->>G: CORS, JSON parser, exact Origin, matching signed CSRF
  G->>R: Continue to versioned complaints router
  R->>R: 30/15 min route limit, DB readiness, JWT/current User, student role
  R->>M: Find complaint by ID and authenticated student owner
  R->>R: Validate strict explanation-only body (5–1000 characters)
  R->>M: Atomic filter: ID + owner + resolved status + __v
  R->>M: Set reopen_requested/currentTechnicianId=null; append actor/time/explanation; increment __v
  alt one matching update
    M-->>B: Safe updated complaint and complete activity history
  else ownership changed or complaint missing
    M-->>B: 404 complaint_not_found
  else status/version changed or duplicate request
    M-->>B: 409 complaint_changed
  end
```

The browser may show the action only for a resolved complaint, but the endpoint independently enforces the current database-backed student role, owner, resolved state and version. A successful write preserves description, resolution and all previous activity entries. The new activity actor comes from `req.auth.user`; request body actor/owner/status fields are rejected.

### M. Admin reviews a reopening request

```mermaid
sequenceDiagram
  participant B as Admin complaint detail
  participant G as Global Express middleware
  participant R as Existing admin decision route
  participant M as MongoDB
  B->>G: POST decision + optional rejection reason + Origin/CSRF
  G->>G: CORS, JSON, exact Origin, matching signed CSRF
  G->>R: Continue to /admin/complaints/:id/decision
  R->>R: Existing 200/15 min write limit, DB readiness, JWT/current User, admin role
  R->>M: Load complaint and its __v
  R->>R: Validate approve_reopen or reject_reopen; rejection reason is required
  R->>M: Atomic filter: ID + reopen_requested status + __v
  alt atomic decision matches current state/version
    alt approve_reopen
      R->>M: Set approved, keep currentTechnicianId null, store admin/time and append reopen_approved
    else reject_reopen
      R->>M: Set resolved, keep currentTechnicianId null, store admin/reason/time and append reopen_rejected
    end
    M-->>B: Reloaded safe detail with complete timeline and resolution
  else another decision won or state changed
    M-->>B: 409 conflict; no history overwritten
  end
```

This reuses the existing admin decision endpoint, route limiter, middleware stack, controller, domain workflow and atomic versioned update. It does not introduce parallel decision logic. Queue/dashboard summaries are loaded from the same status grouping; returning to those pages triggers their normal fresh query.

### N. Assignment after reopening approval

```mermaid
sequenceDiagram
  participant B as Admin complaint detail
  participant G as Global Express middleware
  participant R as Existing assignment route
  participant U as MongoDB User collection
  participant C as MongoDB Complaint collection
  B->>G: PUT /admin/complaints/:id/assignment with technicianId only + Origin/CSRF
  G->>R: CORS/JSON/Origin/CSRF, existing write limit, DB, JWT and admin role
  R->>C: Load approved complaint
  R->>U: Verify selected account is an active technician
  R->>R: Validate allowed body and assign transition
  R->>C: Atomic ID/status/ __v update; set assigned/currentTechnicianId; append assignment activity
  C-->>B: Reloaded complaint detail; technician candidate list refreshed
  Note over R,C: No reassignment reason is required because reopening cleared the former active assignment
```

The same existing active-technician eligibility and version conflict checks apply. The workflow permits assignment from `approved`; it rejects assignment from `reopen_requested`.

### O. Previous technician access revocation

```mermaid
sequenceDiagram
  participant S as Student reopening request
  participant C as Complaint document
  participant T as Previous technician
  S->>C: Atomic status update and currentTechnicianId=null
  T->>C: GET detail / POST note / POST resolve
  C->>C: Route lookup requires currentTechnicianId == authenticated technician ID
  C-->>T: 404 complaint_not_found
  Note over C,T: A stale write also repeats currentTechnicianId, expected status and __v in its atomic update
```

Historical technician IDs remain only in activity metadata for audit display. They are not consulted by technician routes or workflow authorization. A technician selected after admin approval gains access only when a new assignment operation sets `currentTechnicianId` to that technician.

### K. Error and degraded database response

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Express API
  participant M as MongoDB
  B->>A: API request
  A->>A: Global protection and route middleware
  alt database not connected before route
    A-->>B: 503 database_unavailable
  else query/update raises recognized DB error
    A->>M: Mongoose operation
    M-->>A: Connection/selection/network error
    A-->>B: Generic 503 database_unavailable
  else malformed JSON or invalid model data
    A-->>B: 400 generic validation response
  else unexpected error
    A-->>B: 500 Internal server error
    A->>A: Log error name/code only
  end
```

The frontend request layer parses JSON and raises an Error using the API's message, retaining `code` and HTTP status. It does not rewrite `database_unavailable` into `unknown database`. Landing health maps a failed fetch/non-OK response to API unavailable/database unknown; otherwise it displays the database status returned by the health endpoint. Any literal MongoDB `unknown database` text must therefore originate outside the normal generic API response path (for example, a separate terminal/log or development server), unless a page has its own presentation code; it is not generated by the shared API client.

## Authorization and request data boundaries

| Data/action | Boundary enforced by backend | Data returned to browser |
|---|---|---|
| Authentication | Signed JWT cookie; current account lookup and active check on each protected request | User ID/name/email/role only |
| Student complaint item | Query includes authenticated `studentId`; updates include owner, current status and version | Student complaint fields and safe activity; no password/auth data |
| Student reopening | Request update matches authenticated owner, `resolved` status, and version; current assignment is cleared atomically | Existing complaint detail and append-only reopen history |
| Admin operations | Current authenticated role must be admin; workflow services validate current state and safe technician targets | Safe users/complaints, selected technician fields |
| Technician item | Read and write scope includes authenticated `currentTechnicianId`; write repeats that scope atomically | Assigned complaint fields and activity, with no student account profile or authentication fields |
| Cross-site writes | Exact configured Origin, signed matching CSRF cookie and header | Not applicable |
| Complaint history | Workflow activity appended with actor and time; atomic update increments version | Filtered activity representation, no raw document serialization |

Frontend `ProtectedRoute` is only a navigation/UI guard. All API routes independently enforce authentication and role. A caller can bypass the React page and invoke the API directly; backend authorization and resource scoping remain required and are implemented for the routes inventoried above.

## Security comparison, findings and boundaries

### Controls observed

- CORS has one configured origin with credentials; state-changing requests additionally require exact Origin and signed double-submit CSRF validation.
- Password hashes are schema-hidden by default and explicitly selected only for login/registration checks; public serializers return allowlisted fields.
- JWT role data is not trusted: the server loads current account role/status from MongoDB each request.
- Student access is owner-scoped; technician reads and writes are current-assignee scoped; admin routes require an active admin.
- Complaint changes use workflow validation and version/status predicates. Technician start, notes and resolution use one atomic update with current assignee and version predicates, then append actor/time history.
- Admin user listing uses safe fields. Technician user creation is explicitly admin-only and password hashing is server-side.
- Request bodies and query values for complaint/admin/technician workflows are allowlisted and bounded. Errors do not return database details through the API.
- Automated tests include authorization, filtering, concurrent transition behavior, stale/reassigned technician access, Origin/CSRF and DB-unavailable cases for Part 4; existing server/client suites cover prior feature flows.

### Gaps or operational limitations

1. **Logout does not revoke an already copied JWT.** It clears browser cookies only; revocation waits for the one-hour expiration. A server-side session/version denylist would be needed for immediate revocation, with corresponding persistence and operational design.
2. **Rate limits are in-memory and process-local.** Multi-instance deployments do not share counters; production abuse controls would need a shared store and proxy/IP configuration review. The current source sets trust proxy to one hop only in production; actual infrastructure was not inspected.
3. **Some existing routes lack route-level limits.** Student reads and student edit/cancel, plus auth CSRF/session reads, have no explicit route limiter. They still enforce authorization/ownership and database checks. Decide limits based on deployment traffic and add tests if policy requires them.
4. **Production browser deployment cannot be fully verified from source.** Cross-site production cookies require HTTPS and browser acceptance of third-party/cross-site cookies; the actual client/API hosts, TLS, proxy headers, CSP, and browser behavior were outside this source audit.
5. **Legacy role migration is permissive by design.** The `user` role is mapped to student at authentication; login also normalizes legacy account fields and marks `isActive` true when legacy active state permits login. A data migration should be separately reviewed if legacy records remain.
6. **Rate-limit package emits a deprecation warning in the observed runtime.** The default export is deprecated by the installed package version; this is a maintenance warning, not an access-control bypass. Package versions are specified as `latest`, so lockfile/runtime drift is possible; pinning should be handled separately.

No production endpoint was probed, no environment file was read for this report, and no database was connected to or modified as part of the audit. The source does not establish the actual deployment origin, TLS termination, Atlas network settings, or browser policy.

## Stage 3 Part 4 change summary

The technician API adds a current-assignee work queue, assigned detail, start-work, append-note, and resolve endpoints. Start is allowed only from `assigned`; notes and resolution only from `in_progress`. The service uses the existing complaint workflow domain, status/version optimistic concurrency, atomic activity append, authenticated actor IDs and timestamps. The UI adds technician queue and workbench pages with loading, empty/error states, status gating, note submission, resolution confirmation, and activity history. Frontend route guards are role-specific, with backend checks independent of them.

The shared UX follow-up uses `AppShell` for student, admin, technician, and account pages; only role navigation links differ. A responsive drawer has keyboard dismissal and focus restoration. Dashboard greetings and profile identity use the already-restored AuthProvider user. `ComplaintStatus`, `ComplaintProgress`, and `ComplaintTimeline` are shared across roles. The timeline covers all event types in the complaint domain, formats timestamps locally, distinguishes repair notes, and renders only names/role labels and safe contextual values. It never renders activity IDs or raw enum identifiers.

For activity display, complaint detail responses now batch-load referenced users with one `$in` lookup and select only name/email/role. They add safe `actor`, `technician`, and `previousTechnician` display objects; a deleted user resolves to `null`, which the timeline presents as a generic team label. Admin views receive technician email for assignment context; student/technician views receive names and roles. Existing identifier fields in the API payload are retained where they were already present for response compatibility, but the UI does not render those identifiers. Resolution responses also add a safe `resolvedBy` display object. Admin detail exposes a read-only resolution review and technician/reassignment history; viewing it has no state-changing request. Student detail already obtains the resolution through its owner-scoped endpoint, and refreshes while unresolved on a 10-second visible-page interval and on focus, stopping once resolved.

The admin detail root cause was a coupled read: complaint detail and technician candidates were fetched with `Promise.all`, and the page rendered neither result if candidate loading failed. Resolved complaint review does not need assignment candidates. Detail now renders from the complaint response independently and only requests candidates for approved, assigned, or in-progress complaints where assignment controls exist. Assignment failure remains visible without hiding the complaint. Admin queue/detail serializers display the populated current technician using safe public fields while preserving the stored `currentTechnicianId` used by authorization. Assignment time is derived from the latest activity entry matching the current assignee when full history is loaded. Reassignment still uses the existing PUT contract, bounded required reason for reassignments, active-technician validation, status/version conditional update, and fresh detail read. The UI reloads detail and candidate technicians after success and displays request errors without reporting success. No route, authorization rule, status transition, database index, cookie setting, or CSRF behavior changed for this UX work.

The UX regression tests cover read-only admin resolution display, current technician queue/detail fields, reassignment body/reason/error/refresh behavior, student-visible technician resolution, technician completion form validation, role navigation/profile identity/mobile drawer, known activity labels/deleted actor handling, and shared status rendering. Backend tests cover the safe batched actor lookup, names on assignment/reassignment, student and admin resolution visibility, and the existing role/current-assignee restrictions.

## Stage 3 Part 5 change summary

Students can request reopening of their own resolved complaint with a 5–1000 character explanation. The API applies the existing Origin, signed CSRF, JWT/current-account, active-role, database availability, and owner-scoping controls. The request atomically changes the same complaint to `reopen_requested`, clears `currentTechnicianId`, appends the student explanation and actor/time, and increments the document version. The browser shows an explanation form only for resolved complaints and a pending-review state after submission. Student, admin and technician dashboard complaint cards mark complaints with reopening history; the technician workbench surfaces the latest student explanation after a new assignment.

Admins can approve or reject a reopening request through the existing decision endpoint. Approval sets the complaint to `approved`, where the existing assignment route can assign an active technician without a reassignment reason. Rejection requires a 5–1000 character reason, restores the workflow status to `resolved`, and does not restore the former assignment. Both decisions append a typed event and update review metadata atomically against the current status and version. The technician authorization scope remains the current assignment field, so clearing it at request time revokes the former technician's read and write access; historical activity remains available for audit and display.

The reopening API tests exercise the complete complaint lifecycle, student ownership and validation, duplicate/concurrent requests, admin decision races and required rejection reasons, inactive technician rejection, assignment after approval, resolution history, previous technician access revocation, and Origin/CSRF/JWT/role/database-unavailable controls. Student and admin UI tests cover request/review controls and states. The project includes local browser screenshots of student, admin and technician pages and activity history; it does not include an automated browser-driver end-to-end suite.

The audit artifact is documentation; this section records the implementation context at this stage and does not imply a commit.
