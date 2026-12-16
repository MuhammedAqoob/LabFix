# LabFix

LabFix is a small full-stack application foundation with a React/Vite client and an Express API backed by MongoDB.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- MongoDB running locally or a MongoDB connection string

## Setup

Install dependencies for both applications:

```sh
npm --prefix server install
npm --prefix client install
```

Copy `server/.env.example` to `server/.env` and set `MONGODB_URI` to your MongoDB connection string. The API can start without MongoDB, but its health response will report the database as disconnected. Copy `client/.env.example` to `client/.env` if the API is not at `http://localhost:3000/api/v1`.

Start the API and client in separate terminals:

```sh
npm --prefix server run dev
npm --prefix client run dev
```

Open <http://localhost:5173>. The page checks the API at <http://localhost:3000/api/v1/health> and shows process and database connectivity separately. Set `CLIENT_ORIGIN` in `server/.env` when the client runs at a different origin.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm --prefix server start` | Start the API |
| `npm --prefix server run dev` | Start the API with Node's watch mode |
| `npm --prefix server test` | Run API tests |
| `npm --prefix client run dev` | Start the Vite development server |
| `npm --prefix client run build` | Build the client for production |
| `npm --prefix client run preview` | Preview the production client build |

The API listens on port `3000` by default. Set `PORT` to change it. The client uses `VITE_API_BASE_URL` for the API base URL; it defaults to `http://localhost:3000/api/v1`.
