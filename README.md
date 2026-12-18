# LabFix — Campus IT Complaint and Maintenance Management System

LabFix is a MERN application for reporting and resolving campus IT and equipment problems. Students submit complaints and follow their progress; administrators review requests and assign technicians; technicians record repair work and resolutions. If the original repair did not resolve the problem, a student can ask to reopen the same complaint. Its original details, resolution and activity history are retained throughout the workflow.

Repository: [github.com/MuhammedAqoob/LabFix](https://github.com/MuhammedAqoob/LabFix)

## Contents

- [Features](#features)
- [Application screenshots](#application-screenshots)
- [Architecture overview](#architecture-overview)
- [Architecture diagrams](#architecture-diagrams)
- [Complaint lifecycle](#complaint-lifecycle)
- [Technology stack](#technology-stack)
- [Security design](#security-design)
- [API overview](#api-overview)
- [Project structure](#project-structure)
- [Installation and setup](#installation-and-setup)
- [Running locally](#running-locally)
- [Testing](#testing)
- [AI-Assisted Development with Code0](#ai-assisted-development-with-code0)
- [Limitations and future improvements](#limitations-and-future-improvements)
- [Project status](#project-status)

## Features

### Student

- Register as a student and sign in through the shared login page.
- Use a dashboard and complaint list to follow personal requests.
- Submit a complaint with a category, building, room or lab, and description.
- Edit or cancel a complaint while it is pending admin review.
- Track status and the complaint activity timeline.
- Read technician repair notes and resolution summaries.
- Request reopening of a resolved complaint with an explanation, and see the admin decision in its history.

### Administrator

- Sign in to an admin dashboard and complaint review queue.
- Approve or reject new complaints; rejection requires a reason.
- Change priority in supported workflow states.
- Assign active technicians and reassign active work with a reason.
- Inspect assignment history, technician repair notes, and resolution details.
- Review student reopening requests and approve them for reassignment or reject them with a reason.
- Create technician accounts.
- Search and filter the read-only directory of student, technician, and admin accounts.

### Technician

- Sign in through the shared login page and view the assigned-work dashboard and queue.
- Access a complaint only while it is assigned to the current technician account.
- Start assigned work, append repair notes, and submit a resolution summary.
- Review the student's latest reopening explanation when a previously resolved complaint is assigned again.
- Retain the repair and activity history across assignment changes and reopening.

## Application screenshots

These captures show the locally running application. Paths are relative to this README.

### Student experience

The dashboard shows recent complaints, their current status, and a reopening marker where a complaint has previously been reopened.

![Student dashboard with recent complaints and a reopened marker](docs/screenshorts/01-student-dashboard.png)

The complaint detail page shows the current status, resolution summary, and reopening action for a resolved complaint.

![Student complaint detail with resolution and Request Reopening action](docs/screenshorts/02-student-complaint-details.png)

### Admin experience

The admin dashboard highlights reopening requests and links to their review queue.

![Admin dashboard with reopening summary and queue link](docs/screenshorts/03-admin-dashboard.png)

The complaint queue provides status/category/priority filters and shows reopened complaints in its list.

![Admin complaint management queue](docs/screenshorts/04-admin-complaint-management.png)

The read-only directory lists registered users and provides role and account-status filters.

![Admin user directory](docs/screenshorts/05-admin-user-directory.png)

### Technician experience

The workbench makes the latest reopening explanation prominent alongside the complaint status and existing repair details.

![Technician workbench with reopened marker and student explanation](docs/screenshorts/06-technician-workbench.png)

### Complaint lifecycle

The reopening capture shows the student's request form and retained resolution. The activity history preserves the same complaint from submission through admin review, technician assignment, repair work and resolution, then the student's reopening request, admin decision, reassignment and subsequent technician work. The timeline is vertically scrollable; one viewport cannot display every event at once.

![Student complaint reopening form](docs/screenshorts/07-complaint-reopening.png)

![End-to-end complaint activity timeline, including repair, resolution, reopening and reassignment history](docs/screenshorts/08-complaint-activity.png)

## Architecture overview

The client is a React single-page application built with Vite. Role-specific pages call feature API services, which send credentialed HTTP requests to the Express API under `/api/v1`. Express applies global request protections and routes each request through its role-specific middleware, controller and service. Services use Mongoose to validate and query MongoDB. MongoDB Atlas can be used by configuring `MONGODB_URI`; a local MongoDB server is also supported.

The browser never connects directly to MongoDB. It sends the HttpOnly authentication cookie automatically and, for unsafe methods, supplies the signed CSRF cookie value in an `X-CSRF-Token` header. Complaint ownership and current technician assignment are stored on the complaint. Review, resolution and activity history are embedded in that same complaint document.

For deeper source-level request and security analysis, see [Current request and security flows](docs/architecture/current-system-request-and-security-flows.md) and [Login rate-limit notes](docs/security/login-rate-limits.md).

### Supplementary architecture illustrations

These overview images complement the Mermaid diagrams below. The Mermaid definitions remain the editable, source-level descriptions of the application flows.

#### Cross-site request forgery protection

This diagram shows how Origin validation and signed CSRF token checks work together to block forged state-changing requests before they reach the application.

![Defense in depth for cross-site request forgery protection](docs/screenshorts/labfix_architecture4.png)

#### Role-based authorization

After authentication, the backend checks the account's role against the requested operation and denies actions that role cannot perform.

![Role-based authorization after authentication](docs/screenshorts/labfix_architecture6.png)

#### Complaint ownership checks

The diagram contrasts a student's access to their own complaint with a request for another student's complaint, which the backend rejects.

![Backend enforcement of complaint ownership](docs/screenshorts/labfix_architecture7.png)

## Architecture diagrams

### A. High-level system architecture

```mermaid
flowchart LR
  subgraph Browser[User browser]
    UI[React application]
    PAGES[Role-aware student, admin and technician pages]
    CLIENT[Feature API services]
    UI --> PAGES --> CLIENT
  end

  subgraph API[Node.js and Express API]
    MW[Global middleware: CORS, JSON, Origin and CSRF]
    ROUTES[Versioned feature routes]
    CTRL[Controllers]
    SERVICE[Business services and complaint workflow]
    MW --> ROUTES --> CTRL --> SERVICE
  end

  CLIENT -->|Credentialed fetch to /api/v1| MW
  UI -.->|JWT HttpOnly cookie; CSRF cookie and X-CSRF-Token on writes| MW

  subgraph Persistence[Persistence]
    MONGOOSE[Mongoose models and queries]
    DB[(MongoDB Atlas or configured MongoDB)]
    MONGOOSE --> DB
  end

  SERVICE --> MONGOOSE
  NOTE[Browser has no direct database connection]
  UI -.-> NOTE
```

### B. Security request pipeline

```mermaid
flowchart TD
  B[React UI and feature API client] --> CORS[CORS: configured client origin and credentials]
  CORS --> JSON[Express JSON parser]
  JSON --> METHOD{Unsafe method?}
  METHOD -->|GET or other safe method| ROUTE[Versioned API route]
  METHOD -->|POST, PUT, PATCH or DELETE| ORIGIN{Exact configured Origin?}
  ORIGIN -->|No| DENY_ORIGIN[403 Origin rejected]
  ORIGIN -->|Yes| CSRF{Signed CSRF cookie matches header?}
  CSRF -->|No| DENY_CSRF[403 CSRF rejected]
  CSRF -->|Yes| ROUTE

  ROUTE --> CLASS{Route class}
  CLASS -->|Health| HEALTH[Public process and database status]
  CLASS -->|CSRF issue| GETCSRF[Public signed CSRF token and cookie]
  CLASS -->|Logout| LOGOUT[Clear cookies; no JWT or database required]
  CLASS -->|Register or login| AUTHLIMIT[Public auth route and configured rate limit]
  AUTHLIMIT --> AUTHDB[Database availability and credential validation]
  AUTHDB --> AUTHRESP[Safe auth response or generic auth error]

  CLASS -->|Protected feature route| LIMIT[Route-specific limiter when configured]
  LIMIT --> DBREQ[Database availability check]
  DBREQ --> READY{Database connected?}
  READY -->|No| DB503[503 database_unavailable]
  READY -->|Yes| JWT[Verify JWT cookie]
  JWT --> USER[Load current account from MongoDB]
  USER --> ACTIVE{Account exists and is active?}
  ACTIVE -->|No or invalid token| DENY401[401 unauthenticated]
  ACTIVE -->|Yes| ROLE{Current database role allowed?}
  ROLE -->|No| DENY403[403 forbidden]
  ROLE -->|Yes| RESOURCE{Owner or current-assignee scope valid?}
  RESOURCE -->|No| DENY404[404 not found]
  RESOURCE -->|Yes| VALIDATE[Allowlisted input and state validation]
  VALIDATE -->|Invalid| DENY400[400 invalid request]
  VALIDATE --> CTRL[Controller]
  CTRL --> SERVICE[Business service and workflow transition]
  SERVICE --> ATOMIC[Atomic status, resource and __v checks]
  ATOMIC --> MONGOOSE[Mongoose]
  MONGOOSE --> DB[(MongoDB)]

  NOTE[Rate limits are configured per route; their in-memory counters are process-local]
  LIMIT -.-> NOTE
  NOTE2[Unsafe public auth writes still pass global Origin and CSRF checks]
  AUTHLIMIT -.-> NOTE2
  NOTE3[Logout passes global Origin and CSRF checks but skips JWT and database middleware]
  LOGOUT -.-> NOTE3
```

Global middleware runs before all versioned routes. GET requests skip the Origin/CSRF write guard. Health and CSRF issuance are public reads; registration and login are public account operations that still pass the global write guard; logout also passes that guard but needs neither an authenticated JWT nor a database query. Protected route limiters are present where configured; not every route has one.

### C. MongoDB data model

```mermaid
erDiagram
  USER {
    ObjectId _id PK
    string name
    string email UK
    string passwordHash "hidden from normal queries"
    string role "student, technician, or admin"
    boolean isActive
    datetime createdAt
    datetime updatedAt
  }

  COMPLAINT {
    ObjectId _id PK
    ObjectId studentId FK
    string title
    string description
    string category
    object location "embedded building and roomOrLab"
    string priority
    string status
    ObjectId currentTechnicianId FK "nullable active assignment"
    object review "optional embedded decision, actorId, reason, time"
    object resolution "optional embedded summary, actorId, time"
    array activities "embedded history entries with actorId and metadata"
    int __v "optimistic concurrency version"
    datetime createdAt
    datetime updatedAt
  }

  USER ||--o{ COMPLAINT : "owns via studentId"
  USER o|--o{ COMPLAINT : "currently assigned via currentTechnicianId"
```

`Complaint` is the only complaint/work-history collection; location, review, resolution and activity entries are embedded subdocuments, not separate collections. Activity `actorId` references a `User`; assignment metadata keeps current and previous technician references for history. Review and resolution actor IDs also refer to users. Admins perform review and assignment operations; they do not own complaints through a separate relationship. `passwordHash` is internal and excluded from normal user queries and API serializers.

### D. Complaint state machine

```mermaid
stateDiagram-v2
  [*] --> pending_review: Student submits
  pending_review --> pending_review: Student edits eligible details
  pending_review --> cancelled: Student cancels
  pending_review --> approved: Admin approves
  pending_review --> rejected: Admin rejects with reason
  approved --> assigned: Admin assigns an active technician
  assigned --> in_progress: Current technician starts work
  assigned --> assigned: Admin reassigns with reason
  in_progress --> in_progress: Current technician adds repair note
  in_progress --> resolved: Current technician records resolution
  in_progress --> assigned: Admin reassigns with reason
  resolved --> reopen_requested: Owner requests reopening with explanation
  reopen_requested --> approved: Admin approves; complaint is unassigned
  reopen_requested --> resolved: Admin rejects with reason; prior resolution remains
  approved --> assigned: Admin assigns technician after reopening approval
```

These transitions follow the `decideComplaintTransition` workflow. Reopening clears the current technician and preserves existing complaint history. Approval returns it to the `approved` queue; a separate assignment selects the next active technician. Rejection returns it to `resolved` without restoring the former assignment. Priority changes are an admin operation in supported active states and do not change the lifecycle status.

#### Complaint lifecycle and role actions

This visual overview maps the main complaint states to student, admin, and technician actions, including admin review before a reopened complaint can be assigned again.

![Complaint lifecycle states and permitted role actions](docs/screenshorts/labfix_architecture12.png)

### E. End-to-end complaint sequence

```mermaid
sequenceDiagram
  actor Student
  actor Admin
  actor Technician1 as First technician
  actor Technician2 as Newly assigned technician
  participant UI as React browser
  participant API as Express API
  participant DB as MongoDB

  Student->>UI: Enter complaint details
  UI->>API: POST /api/v1/complaints + JWT/Origin/CSRF
  API->>DB: Store pending_review complaint and submission activity
  DB-->>UI: Safe complaint response

  Admin->>UI: Review pending complaint
  UI->>API: POST /api/v1/admin/complaints/:id/decision (approve)
  API->>DB: Mark approved and record admin activity
  Admin->>UI: Select active technician
  UI->>API: PUT /api/v1/admin/complaints/:id/assignment
  API->>DB: Set assigned technician and record assignment event

  Technician1->>UI: Open assigned work
  UI->>API: POST /api/v1/technician/complaints/:id/start
  API->>DB: Set in_progress and record work_started
  Technician1->>UI: Add repair note
  UI->>API: POST /api/v1/technician/complaints/:id/notes
  API->>DB: Append repair_note_added
  Technician1->>UI: Submit resolution summary
  UI->>API: POST /api/v1/technician/complaints/:id/resolve
  API->>DB: Set resolved and store resolution/activity
  Student->>UI: View own complaint and resolution
  UI->>API: GET /api/v1/complaints/:id
  API->>DB: Read owner-scoped complaint and history
  DB-->>UI: Safe resolution and activity timeline

  Student->>UI: Explain why the repair did not resolve the issue
  UI->>API: POST /api/v1/complaints/:id/reopen-requests
  API->>DB: Atomically set reopen_requested, clear assignee, append explanation
  Admin->>UI: Review reopening request
  UI->>API: POST /api/v1/admin/complaints/:id/decision (approve_reopen)
  API->>DB: Set approved without an assignee and record reopen_approved
  Admin->>UI: Assign a new active technician
  UI->>API: PUT /api/v1/admin/complaints/:id/assignment
  API->>DB: Set the new currentTechnicianId and record assignment event
  Technician2->>UI: Read reopening explanation and repair history
  Technician2->>UI: Start work, add notes, and resolve again
  UI->>API: POST /api/v1/technician/complaints/:id/start
  API->>DB: Set in_progress and append work_started
  UI->>API: POST /api/v1/technician/complaints/:id/notes
  API->>DB: Append repair_note_added
  UI->>API: POST /api/v1/technician/complaints/:id/resolve
  API->>DB: Set resolved and append later resolution/activity
  Student->>UI: See the later resolution in the same history
```

Each unsafe browser request also passes the global configured-Origin and signed-CSRF checks. Protected API routes independently validate the current database-backed role and resource scope. State-changing complaint operations use expected state/version predicates; the student reopen request clears the prior technician assignment atomically.

## Technology stack

| Area | Technologies used |
| --- | --- |
| Frontend | React, React Router, Vite, Tailwind CSS through `@tailwindcss/vite`, Lucide React |
| Backend | Node.js ES modules, Express, Mongoose, dotenv, CORS, express-rate-limit |
| Database | MongoDB; MongoDB Atlas or a reachable local MongoDB instance via `MONGODB_URI` |
| Authentication and security | `jose` for signed JWTs, `bcryptjs` for password hashing, Node.js cryptographic APIs for CSRF tokens and secret handling, HttpOnly cookies |
| API testing | Node.js built-in test runner, Supertest, mongodb-memory-server |
| Client testing | Vitest, jsdom, React Testing Library |
| Development and build | npm, Vite, Node.js watch mode |

Dependency versions are managed by the checked-in package lockfiles. The frontend test dependency `jsdom` declares Node compatibility as `^22.22.2 || ^24.15.0 || >=26.0.0`; use one of those supported Node release lines for the full test toolchain. The package manifests do not pin an npm version.

## Security design

- Passwords are hashed with bcrypt before persistence. The user schema hides `passwordHash` from normal query results; API serializers use explicit safe fields.
- Authentication uses an HS256 JWT in an HttpOnly cookie. The API reloads the account for protected requests and checks the current database role and active state rather than trusting role claims stored in the token.
- State-changing requests require the exact configured `CLIENT_ORIGIN` and a signed double-submit CSRF token: the CSRF cookie must match the `X-CSRF-Token` header.
- Backend role checks protect every student, admin, and technician feature route. Student complaint queries are owner-scoped; technician reads and writes require the current `currentTechnicianId` assignment.
- Request validators reject unknown/protected body fields and enforce bounded values. The complaint workflow service checks role, resource and allowed transition.
- Complaint updates use atomic predicates over complaint ID, owner or current technician, expected status and Mongoose `__v`. Activity entries are appended in the same update to prevent stale requests from overwriting concurrent changes.
- Configured route limits include registration (5/IP/15 minutes), complaint creation (20/IP/15 minutes), student reopening (30/IP/15 minutes), admin reads (120/IP/15 minutes), admin writes (200/IP/15 minutes), technician provisioning (5/IP/15 minutes), and technician reads/writes (120/60 per IP per 15 minutes). Login has a broad limit of 30 submissions per IP per 15 minutes plus a separate five failed-credential limit per normalized email/IP. Student reads and edit/cancel operations and auth CSRF/session reads have no route-specific limiter.

Known boundaries:

- Rate-limit counters use an in-memory store and are local to one backend process; they are not shared across multiple instances and reset when the process restarts.
- Logout clears browser cookies but does not immediately revoke a copied JWT. Tokens expire after one hour; there is no server-side revocation list.
- Production hosting, proxy configuration, TLS, and real cross-site browser cookie behavior have not been verified. The repository does not include a deployment configuration.
- The role route guards in React improve navigation but do not replace backend authentication and authorization.

## API overview

All API routes use the `/api/v1` prefix. Unsafe methods require the global exact-Origin and CSRF checks, including public registration, login, and logout requests.

### Health and authentication

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/health` | Public; reports process and database status |
| GET | `/api/v1/auth/csrf` | Public; issues signed CSRF cookie and token |
| POST | `/api/v1/auth/register` | Public registration; creates student accounts only |
| POST | `/api/v1/auth/login` | Public login; issues authentication and CSRF cookies |
| POST | `/api/v1/auth/logout` | Public cookie clearing; valid Origin and CSRF required, no JWT/database required |
| GET | `/api/v1/auth/me` | Authenticated account |

### Student complaints

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | `/api/v1/complaints` | Student; create own complaint |
| GET | `/api/v1/complaints/mine` | Student; list own complaints |
| GET | `/api/v1/complaints/:id` | Owning student; read details, resolution and history |
| PATCH | `/api/v1/complaints/:id` | Owner; edit while pending review |
| POST | `/api/v1/complaints/:id/cancellation` | Owner; cancel while pending review |
| POST | `/api/v1/complaints/:id/reopen-requests` | Owner; request reopening while resolved |

### Admin operations

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/admin/complaints` | Admin; filtered complaint queue and summary |
| GET | `/api/v1/admin/complaints/:id` | Admin; complaint detail and history |
| POST | `/api/v1/admin/complaints/:id/decision` | Admin; approve/reject initial review or approve/reject reopening |
| PUT | `/api/v1/admin/complaints/:id/assignment` | Admin; assign or reassign an active technician |
| PATCH | `/api/v1/admin/complaints/:id/priority` | Admin; change priority in supported states |
| GET | `/api/v1/admin/technicians` | Admin; list active technician candidates |
| POST | `/api/v1/admin/technicians` | Admin; provision a technician account |
| GET | `/api/v1/admin/users` | Admin; read-only directory of all roles |

### Technician operations

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/technician/complaints` | Technician; current assignments only |
| GET | `/api/v1/technician/complaints/:id` | Current assigned technician |
| POST | `/api/v1/technician/complaints/:id/start` | Current assignee; start assigned work |
| POST | `/api/v1/technician/complaints/:id/notes` | Current assignee; append repair note while in progress |
| POST | `/api/v1/technician/complaints/:id/resolve` | Current assignee; resolve in-progress work |

The detailed [request and security flow report](docs/architecture/current-system-request-and-security-flows.md) includes middleware order, request sequence diagrams, rate-limit details and authorization boundaries.

## Project structure

```text
LabFix/
├── README.md
├── client/
│   ├── .env.example
│   ├── package.json
│   ├── package-lock.json
│   └── src/
│       ├── auth/          # Authentication provider and protected routes
│       ├── components/    # Shared layout, complaint presentation and feedback
│       ├── pages/         # Student, admin, technician and account pages
│       └── services/      # Feature API clients
├── server/
│   ├── .env.example
│   ├── package.json
│   ├── package-lock.json
│   ├── src/
│   │   ├── controllers/   # HTTP request/response coordination
│   │   ├── domain/        # Complaint states and activity types
│   │   ├── middleware/    # Auth, CSRF/Origin, database and input controls
│   │   ├── models/        # Mongoose User and Complaint schemas
│   │   ├── routes/        # Versioned health, auth and role routes
│   │   ├── scripts/       # Explicit admin provisioning command
│   │   ├── security/      # JWT, CSRF, password and validation helpers
│   │   └── services/      # Workflow and persistence operations
│   ├── test/              # API, security, model and workflow tests
│   └── test-support/      # Isolated MongoDB test setup
└── docs/
    ├── architecture/     # Request and security flow report
    ├── security/         # Login rate-limit design notes
    └── screenshorts/     # Locally captured application and Code0 images
```

Local environment files, `.code0/`, dependency folders, build output and MongoDB test binaries are excluded from Git by `.gitignore`.

## Installation and setup

### Requirements

- Node.js `^22.22.2`, `^24.15.0`, or `>=26.0.0` for the locked frontend test toolchain.
- npm (the version bundled with the selected Node.js installation is suitable; the repository does not pin npm).
- A MongoDB instance reachable from the API. Use a local MongoDB server or a MongoDB Atlas database.

### Clone and install

```powershell
git clone https://github.com/MuhammedAqoob/LabFix.git
Set-Location LabFix
npm.cmd --prefix server ci
npm.cmd --prefix client ci
```

PowerShell users can call `npm.cmd` if the shell blocks the `npm.ps1` script because of its execution policy.

### Configure the server

Copy the example file and edit the local copy:

```powershell
Copy-Item server/.env.example server/.env
```

Set `MONGODB_URI`, `CLIENT_ORIGIN`, `PORT`, and `NODE_ENV` in `server/.env`. For the normal local Vite origin, use the configured origin `http://localhost:5173` and the API port `3000`. The example points to a local MongoDB database named `labfix`. For Atlas, create a database user, use your own Atlas connection URI and database name, and add the development machine's public IP to the Atlas project's Network Access IP Access List. Keep access limited to the required IPs; do not put real credentials in this repository.

Generate two independent secrets from a terminal by running this command twice. Use a different generated value for each variable:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Paste the outputs into `JWT_SECRET` and `CSRF_SECRET`. Each must encode at least 32 random bytes, and the values must not match. The server refuses to start if either value is missing or invalid.

The initial admin can be provisioned explicitly after MongoDB and the environment are configured. Set `ADMIN_EMAIL` and an `ADMIN_PASSWORD` of 12–72 UTF-8 bytes in `server/.env`, then run:

```powershell
npm.cmd --prefix server run seed:admin
```

This command is manual and is not run at server startup. It creates an admin if that email has no account; it will not promote a student or technician account. Use a secure password and do not commit the local environment file.

### Configure the client

The client defaults to `http://localhost:3000/api/v1`, so no client environment file is needed for the default local setup. If the API uses another base URL, copy and edit the example:

```powershell
Copy-Item client/.env.example client/.env
```

Set `VITE_API_BASE_URL` to the API base URL ending in `/api/v1`. If you change the Vite origin or port, update `CLIENT_ORIGIN` in the server environment to that exact origin; credentialed CORS does not accept a wildcard.

`.env` files are ignored by Git. Each developer must create and configure their own local environment files.

## Running locally

Run each application in a separate PowerShell terminal from the repository root.

Terminal 1 — API:

```powershell
npm.cmd --prefix server run dev
```

Terminal 2 — React/Vite client:

```powershell
npm.cmd --prefix client run dev
```

Open the local Vite URL printed in the client terminal (default: <http://localhost:5173>). The API listens on port `3000` by default. Check API and database status at <http://localhost:3000/api/v1/health>.

The API begins listening while it attempts an initial MongoDB connection. Health can report `connecting` or `disconnected` while the API is available in degraded mode; database-dependent operations return `503 database_unavailable` until MongoDB connects. Check `MONGODB_URI`, database credentials, and Atlas Network Access when the database remains unavailable.

## Testing

Run the server and client checks from the repository root:

```powershell
npm.cmd --prefix server test
npm.cmd --prefix client test
npm.cmd --prefix client run build
```

The server suite uses Node's built-in test runner and Supertest against an isolated `mongodb-memory-server` database. It covers authentication, password behavior, Origin/CSRF protection, authorization, database lifecycle and degraded responses, student complaint operations, admin review and assignment, technician repair operations, reopening, stale-assignment access revocation, input validation and concurrent state transitions. The client suite uses Vitest, jsdom and React Testing Library for authentication context, protected routes, dashboards, complaint forms, workflow actions and shared interface components. The production build command checks that Vite can compile the client.

The project does not include an automated browser-driver end-to-end suite. The screenshots are captures of the locally running application and its complaint lifecycle views; they complement, but do not replace, automated API and client tests.

## AI-Assisted Development with Code0

Code0 was used during the **early** development of LabFix as a VS Code orchestration and development-control environment connected to the developer's Codex engine. Code0 and Codex had different roles: Code0 provided planning, task visibility and Git Tree views; Codex was the integrated code-generation and software-engineering engine. The developer later continued development directly through Codex, outside the Code0 workflow. Code0 is not being attributed with every later Stage 3 feature.

| Development activity | How Code0 was used | How it helped and what was independently checked |
| --- | --- | --- |
| Structured planning | The Plan Maker proposed an implementation plan and task breakdown. The developer reviewed and approved the plan before implementation could proceed. | The approval gate kept the developer in control of scope and sequence. The developer could inspect the proposed work before AI-assisted changes began. |
| Early MERN implementation coordination | Code0 passed approved engineering work to its configured Codex engine. Available history does not reliably identify individual feature commits as Code0-generated, so no specific later Stage 3 feature is attributed to Code0 here. | This separates Code0's orchestration/control role from Codex's code-generation role without overstating which files or features Code0 authored. |
| Task tracking | The Code0 Tasks view showed the organized work items and their progress. | It helped the developer follow the task structure and see which planned work was reported as addressed. The screenshot below shows this task/progress interface. |
| Git change inspection | Code0 Git Tree displayed the working tree, local commits and comparison with `origin/main`. | It provided a visual way to review pending changes and repository state before committing; terminal Git inspection remained available as well. |
| Independent verification | The developer ran the project's API and client tests, built the client, inspected Git changes, and used the locally running application in a browser during development. | These checks provided evidence beyond generated code. At the latest recorded verification for the current workflow, the server suite passed 92 tests, the client suite passed 37 tests, and the production build succeeded. The project has no full automated browser E2E suite. |

### Code0-assisted workflow and approval gate

```mermaid
flowchart TD
  DEVELOPER[Developer defines a task] --> PLAN[Code0 Plan Maker proposes a plan and task breakdown]
  PLAN --> REVIEW[Developer reviews the proposed plan]
  REVIEW --> APPROVAL{Developer approves?}
  APPROVAL -->|No| REVISE[Plan is revised or rejected; implementation stays blocked]
  APPROVAL -->|Yes| ORCHESTRATE[Code0 orchestrates the approved work]
  ORCHESTRATE --> CODEX[Integrated Codex engine performs code-generation and engineering work]
  CODEX --> TASKS[Code0 Tasks shows task organization and reported progress]
  TASKS --> INSPECT[Developer inspects the resulting changes]
  INSPECT --> GITTREE[Code0 Git Tree shows working tree, commits, and origin comparison]
  GITTREE --> VERIFY[Developer independently runs tests, build, local app/API checks, and Git inspection]
  VERIFY --> COMMIT[Developer commits reviewed changes]
```

The diagram describes the Code0 workflow used during early development. It does not imply that every implementation task or Stage 3 change used Code0. Later development continued directly with Codex outside this Code0 workflow.

**Code0 Tasks** — the Plan Maker/task organization and progress interface:

![Code0 Tasks panel showing organized tasks and progress](docs/screenshorts/codezerotasks.png)

**Code0 Git Tree** — the developer's view of local changes, local commits and the origin comparison:

![Code0 Git Tree showing branch history and uncommitted changes](docs/screenshorts/codezerogittree.png)

The screenshots are genuine captures supplied with the project; their contents were not altered. [Code0 on the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=frigga.code0).

## Limitations and future improvements

### Current limitations

- The repository provides local development setup, not a verified public deployment. No public application URL is available to report.
- Complaint attachments and user-facing email/push notifications are not implemented in the current source.
- Rate limiting uses a process-local in-memory store; a multi-instance deployment would need shared rate-limit storage and infrastructure-aware IP configuration.
- Logout clears cookies but cannot revoke a previously copied JWT before its one-hour expiration.
- Production TLS, proxy setup, cross-site cookie behavior, centralized monitoring and alerting have not been verified or configured in this repository.
- The current admin technician provisioning flow uses an initial password; an invitation and password-setup flow would be preferable for a production deployment.

### Possible next steps

- Add further locally captured responsive views if they become useful for project documentation.
- Add a production deployment with documented TLS, proxy, CORS and cookie configuration.
- Add shared rate-limit storage and operational monitoring for a multi-instance deployment.
- Add immediate session revocation, notifications and attachment support with explicit privacy and storage controls.

## Project status

LabFix is a locally testable internship assessment project. It is not represented as a commercial or production-deployed service. Use the setup instructions and screenshots as the local evaluation path; there is no public demo URL or video link.
