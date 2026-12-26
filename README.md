# KrishiHaat Server

Backend API for **KrishiHaat** (Assignment 10) — a farm-to-home harvest pre-order platform connecting verified farmer groups (operators) with buyers in Bangladesh.

## Live URLs

- **Live Client:** https://krishihaat-client-six.vercel.app
- **Live API:** https://krishihaat-server-u2we.onrender.com
- **Health Check:** https://krishihaat-server-u2we.onrender.com/api/health
- **Client Repository:** https://github.com/reduanahmed2022-reduan/krishihaat-client
- **Server Repository:** https://github.com/reduanahmed2022-reduan/krishihaat-server

> Render free tier: the API may take a short time to wake up on the first request after inactivity.

## Admin Demo Credentials (Submission)

- **Admin Login URL:** https://krishihaat-client-six.vercel.app/login
- **Admin Email:** admin@krishihaat.test
- **Admin Password:** Admin@12345

This is a dedicated demo admin account for evaluation only.

This is a dedicated demo admin account for evaluation only.

## Project Scope (Real)

- 3 roles: **user (buyer)**, **operator (farmer group)**, **admin**.
- 5 domain collections: **users**, **crops**, **batches**, **orders**, **payments**.
- Authentication: Better Auth (email/password) + Google social sign-in.
- Crops: admin CRUD (public crop list for selection).
- Harvest batches: public list/detail with server-side search, filter, sort, and pagination (**9 per page**), plus operator batch management and status flow.
- Pre-order by kg with server-side validation and stock-safe order/payment handling.
- Payment: SSLCommerz sandbox flow (initiation + callback/IPN verification).
- Operator verification: admin approves/unblocks/blocks users and verifies operators.
- Dashboards for user/operator/admin.
- ONE AI feature: Gemini **Harvest Assistant** (server-side, uses real open-batch context).

## Technology Stack

- **Runtime:** Node.js, Express 4, TypeScript
- **Database:** MongoDB with Mongoose
- **Authentication:** Better Auth (`better-auth`) with MongoDB adapter + JWT plugin
- **Validation:** Zod
- **Payments:** SSLCommerz sandbox checkout with server-side validation/IPN handling
- **AI:** Google Gemini via `@google/genai` (server-side only)

## Packages (from package.json)

**Dependencies**
- `@google/genai` ^3.11.1
- `better-auth` 1.7.30
- `express` 4.21.2
- `mongodb` 6.20.0
- `mongoose` 8.24.15
- `zod` 3.25.76

**Dev dependencies**
- `@types/express` 4.17.25
- `@types/node` 22.20.8
- `@typescript-eslint/eslint-plugin` 8.76.0
- `@typescript-eslint/parser` 8.76.0
- `eslint` 8.57.1
- `typescript` 5.9.3

## API Routes (actual)

Base URL (local): `http://localhost:5001`

### Health
- `GET /api/health` — Health check

### Auth (Better Auth handler)
- `ALL /api/auth/*` — Better Auth (email/password + Google)

### Users
- `GET /api/users/me` — Current user profile (auth)
- `PATCH /api/users/me` — Update own profile (auth)

### Crops
- `GET /api/crops` — Public crop list
- `POST /api/crops` — Create crop (admin)
- `PATCH /api/crops/:id` — Update crop (admin)
- `DELETE /api/crops/:id` — Delete crop (admin)

### Batches
- `GET /api/batches` — Public batch list (search/filter/sort/pagination, 9/page)
- `GET /api/batches/:id` — Public batch details
- `GET /api/batches/my` — My batches (operator)
- `POST /api/batches` — Create batch (verified operator)
- `PATCH /api/batches/:id` — Update batch (verified operator)
- `PATCH /api/batches/:id/status` — Update batch status (verified operator)
- `DELETE /api/batches/:id` — Delete batch (verified operator)
- `GET /api/batches/:id/orders` — Orders for a batch (verified operator, own batch)

### Orders
- `POST /api/orders` — Create pre-order / initiate payment (buyer)
- `GET /api/orders/my` — My orders (buyer)
- `GET /api/orders/my/stats` — My order stats (buyer)
- `GET /api/orders/my/:tranId` — My order by transaction (buyer)

### Payment (SSLCommerz)
- `GET/POST /api/payment/success` — Payment success callback
- `GET/POST /api/payment/fail` — Payment fail callback
- `GET/POST /api/payment/cancel` — Payment cancel callback
- `POST /api/payment/ipn` — Payment IPN
- `GET /api/payment/my` — My payments (buyer, auth)
- `/api/payments/*` — Same payment router mounted for callback compatibility

### Operator
- `GET /api/operator/stats` — Operator dashboard stats (verified operator)
- `GET /api/operator/orders` — Operator orders (verified operator)
- `GET /api/operator/orders/details` — Operator order details (verified operator)
- `GET /api/operator/payments` — Operator payments/earnings (verified operator)

### Admin
- `GET /api/admin/stats` — Admin dashboard stats
- `GET /api/admin/users` — List users
- `PATCH /api/admin/users/:id` — Update user (role/block/unblock)
- `PATCH /api/admin/users/:id/verify` — Verify/unverify operator
- `GET /api/admin/batches` — List batches
- `GET /api/admin/orders` — List all orders
- `GET /api/admin/payments` — List payments
- `GET /api/admin/payment-reviews` — Payment review records (admin)
- `POST /api/admin/orders/:id/refund` — Mark refund completed (admin)

### AI
- `POST /api/ai/harvest-assistant` — Gemini Harvest Assistant (buyer, rate-limited)

## Environment Variables (.env.example)

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | Optional | API port (default 5001) |
| `NODE_ENV` | Optional | `development` / `test` / `production` |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `BETTER_AUTH_SECRET` | Yes | Better Auth secret |
| `BETTER_AUTH_URL` | Yes | Server base URL (e.g. http://localhost:5001) |
| `CLIENT_URL` | Yes | Client origin for CORS/trusted origins |
| `GOOGLE_CLIENT_ID` | Optional | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Optional | Google OAuth client secret |
| `SSLCOMMERZ_STORE_ID` | Yes (for payment) | SSLCommerz store ID |
| `SSLCOMMERZ_STORE_PASSWORD` | Yes (for payment) | SSLCommerz store password |
| `SSLCOMMERZ_IS_SANDBOX` | Optional | `true` for sandbox (default true) |
| `PAYMENT_CALLBACK_BASE_URL` | Optional (required in production) | Public base URL for SSLCommerz callbacks/IPN |
| `GEMINI_API_KEY` | Yes (for AI) | Gemini API key (server-only) |
| `GEMINI_MODEL` | Optional | Gemini model name |
| `SEED_ADMIN_EMAIL` | For seed | Seed admin email |
| `SEED_ADMIN_PASSWORD` | For seed | Seed admin password |
| `SEED_OPERATOR_EMAIL` | For seed | Seed operator email |
| `SEED_OPERATOR_PASSWORD` | For seed | Seed operator password |
| `SEED_USER_EMAIL` | For seed | Seed buyer email |
| `SEED_USER_PASSWORD` | For seed | Seed buyer password |
| `TRUST_PROXY` | Optional | Set to `1` behind one reverse proxy |

## Setup

```bash
npm install
cp .env.example .env
npm run build
npm run dev
```

Run seed (after env + DB are configured): `npm run seed`

## SSLCommerz Sandbox

- Set `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD`.
- Keep `SSLCOMMERZ_IS_SANDBOX=true` for sandbox.
- Set `PAYMENT_CALLBACK_BASE_URL` to a publicly reachable server URL.
- SSLCommerz sandbox payment flow was tested successfully.

## Notes / Limitations

- **Live Client:** https://krishihaat-client-six.vercel.app
- **Live API:** https://krishihaat-server-u2we.onrender.com
- Render free tier may delay the first request after inactivity.
- Google sign-in requires valid Google OAuth credentials and correct redirect/origin setup.
- Gemini requires a valid API key/model and quota.
- The integration test `tests/payment.reservation.integration.test.mjs` requires an isolated MongoDB database named `krishihaat_sandbox` and was not executed in this workspace.
