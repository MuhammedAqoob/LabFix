# LabFix

LabFix is a small full-stack application foundation with a React/Vite client and an Express API backed by MongoDB.

## Requirements

- Node.js 22.22.2+, 24.15.0+, or 26.0.0+ (required by the locked jsdom/Vitest test toolchain)
- npm
- MongoDB running locally or a MongoDB connection string

## Setup

Install dependencies for both applications:

```sh
npm --prefix server install
npm --prefix client install
```

Copy `server/.env.example` to `server/.env`. Set `MONGODB_URI`, `CLIENT_ORIGIN`, `PORT`, and `NODE_ENV`. Generate two independent secrets locally and paste them into `JWT_SECRET` and `CSRF_SECRET`; from the `server` directory, run this command twice, using a different output for each variable:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Each secret must decode to at least 32 random bytes. Do not reuse one value for both secrets. For local development use `NODE_ENV=development` and `CLIENT_ORIGIN=http://localhost:5173`. For production, use `NODE_ENV=production`; cookies use `SameSite=None; Secure` to support separate Vercel and Render origins. Browsers may block third-party cookies in cross-site deployments, depending on browser settings. LabFix does not configure a Vercel rewrite or proxy.

Set `ADMIN_EMAIL` and a 12–72 UTF-8 byte `ADMIN_PASSWORD` before manually running `npm --prefix server run seed:admin`. The seed is idempotent for an existing admin and refuses to promote a student or technician. It is never run automatically. Existing Stage 1 admin documents keep their records; on successful login, legacy scrypt hashes and old account fields are upgraded without dropping the old fields. The API starts without MongoDB and reports degraded health; authentication operations return `503 database_unavailable` until MongoDB is reachable. Copy `client/.env.example` to `client/.env` if the API is not at `http://localhost:3000/api/v1`.

Start the API and client in separate terminals:

```sh
npm --prefix server run dev
npm --prefix client run dev
```

Open <http://localhost:5173>. The landing page checks the API at <http://localhost:3000/api/v1/health> and shows API and database connectivity separately. Students can register, submit and track their own complaints, edit or cancel complaints while pending review, and review complaint activity. Authentication uses a 60-minute HS256 JWT in an HttpOnly cookie. State-changing requests require the exact configured Origin and a 15-minute signed CSRF token; the token is returned in JSON and held in frontend memory. Login and registration are limited to five attempts per 15 minutes; complaint creation is limited to twenty attempts per 15 minutes per client IP. These rate limits use an in-memory store, so they apply per backend process and are not shared across multiple Render instances.

Administrators can sign in through the shared login page and use `/admin` to review complaints, decide, assign/reassign technicians, change priority, and create technician accounts. Technician account creation is restricted to administrators; public registration continues to create students only. Share initial technician credentials through a secure channel. This assessment-scale setup uses an initial password; production provisioning should use an invitation and password-setup flow.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm --prefix server start` | Start the API |
| `npm --prefix server run dev` | Start the API with Node's watch mode |
| `npm --prefix server run seed:admin` | Create the initial administrator from `ADMIN_EMAIL` and `ADMIN_PASSWORD` |
| `npm --prefix server test` | Run API tests against isolated `mongodb-memory-server`; `MONGOMS_DOWNLOAD_DIR` can select the temporary MongoDB binary directory |
| `npm --prefix client run dev` | Start the Vite development server |
| `npm --prefix client run build` | Build the client for production |
| `npm --prefix client test` | Run frontend authentication tests |
| `npm --prefix client run preview` | Preview the production client build |

The API listens on port `3000` by default. Set `PORT` to change it. The client uses `VITE_API_BASE_URL` for the API base URL; it defaults to `http://localhost:3000/api/v1`.
