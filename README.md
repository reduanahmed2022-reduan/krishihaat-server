# KrishiHaat Server

Backend API for **KrishiHaat** — a farm-to-home harvest pre-order platform connecting verified farmer groups (operators) with buyers in Bangladesh.

## Project Overview

KrishiHaat is a full-stack, role-based marketplace where verified farmer groups publish upcoming harvest batches, buyers pre-order by quantity (kg), and payments are processed through SSLCommerz. The backend provides REST APIs for authentication integration, crop/batch/order management, payment verification, AI assistance, and role-based dashboards.

- **Student Live URL:** https://krishihaat-server-u2we.onrender.com
- **Instructor Demo:** https://krishihaat.vercel.app (instructor demo project, not this student's deployment)
- **Client Repository:** https://github.com/reduanahmed2022-reduan/krishihaat-client
- **Server Repository:** https://github.com/reduanahmed2022-reduan/krishihaat-server

## Admin Demo Credentials (Submission)

- **Admin Login URL:** https://krishihaat-client-six.vercel.app/login
- **Admin Email:** admin@krishihaat.test
- **Admin Password:** Admin@12345
- **Live API:** https://krishihaat-server-u2we.onrender.com
-  **Live site:** https://krishihaat-client-six.vercel.app
 

No real production admin credentials, passwords, tokens, or secrets are documented here.

## Technology Stack

- **Runtime:** Node.js, Express 4, TypeScript
- **Database:** MongoDB with Mongoose
- **Authentication:** Better Auth (`better-auth`) with MongoDB adapter + JWT plugin
- **Validation:** Zod
- **Payments:** SSLCommerz Hosted Checkout (sandbox/live configurable) with server-side validation/IPN handling
- **AI:** Google Gemini via `@google/genai` (server-side only)
- **Security/Platform:** CORS allowlist, cookie-based auth, role middlewares, rate limiting, centralized error handling

## Backend Architecture

Modular, feature-based structure (route/controller/service/model per domain):

```text
src/
  app.ts                    # Express app, middleware, route mounting
  server.ts                 # Bootstrap/startup
  config/                   # env, auth, db, constants, auth policy
  middlewares/              # cors, auth/role guards, rate limit, errors
  modules/
    admin/                  # admin stats/users/batches/payments
    ai/                     # Gemini harvest assistant
    batch/                  # harvest batch CRUD/listing/status
    crop/                   # crop CRUD/listing
    operator/               # operator stats/orders
    order/                  # buyer pre-order + order queries
    payment/                # SSLCommerz init/callback/IPN/validation
    user/                   # profile endpoints
  scripts/                  # seed and utility scripts
  types/                    # shared types
  utils/                    # helpers (ApiError, async handler, etc.)
```

## Key Features (Verified in Implementation)

- Better Auth authentication integration (email/password + Google social provider config)
- Role-based access control: `user` (buyer), `operator` (farmer group), `admin`
- Operator verification workflow (`isVerified`) enforced for operator batch operations
- Crop management (admin create/update/delete; public list)
- Harvest batch listing/details with server-side search, filtering, sorting, and pagination
- Batch lifecycle/status management (open/dispatched/delivered/cancelled) with ownership checks
- Pre-order creation with server-side price/quantity validation
- Stock reservation/finalization safeguards (atomic stock checks; no overselling guard in payment finalization)
- SSLCommerz payment initialization, browser callback handling, IPN handling, and server-side validation
- Order/payment history and admin/operator dashboard data endpoints
- AI Harvest Assistant endpoint (buyer-only, Gemini server-side, uses real open-batch context)
- Health endpoint for deployment checks
- Responsive frontend support via API design (frontend is a separate Next.js app)

**Note:** External integrations (Google OAuth, SSLCommerz sandbox/live gateway, Gemini API, MongoDB deployment) require correct credentials/configuration. Real SSLCommerz sandbox end-to-end payment flow is not claimed as verified in this workspace (see Known Limitations).

## API Documentation (Actual Routes)

Base URL (local default): `http://localhost:5001`

### Health
- `GET /api/health` — Health check

### Auth (Better Auth mounted at `/api/auth/*`)
- `POST /api/auth/sign-up/email`
- `POST /api/auth/sign-in/email`
- `POST /api/auth/sign-out`
- `GET /api/auth/get-session`
- Google social sign-in is handled by Better Auth when Google credentials are configured (server-side config).

### Users
- `GET /api/users/me` — Authenticated user profile
- `PATCH /api/users/me` — Update own profile

### Crops
- `GET /api/crops` — Public crop list
- `POST /api/crops` — Admin create crop
- `PATCH /api/crops/:id` — Admin update crop
- `DELETE /api/crops/:id` — Admin delete crop

### Batches
- `GET /api/batches` — Public batch list (supports server-side `search`, `category`, `district`, `sort`, `page`, `limit` query params)
- `GET /api/batches/:id` — Public batch details
- `GET /api/batches/my` — Operator: own batches
- `GET /api/batches/:id/orders` — Verified operator: orders for own batch
- `POST /api/batches` — Operator: create batch (verified operator checks enforced in service flow)
- `PATCH /api/batches/:id` — Operator: update own batch
- `PATCH /api/batches/:id/status` — Operator: update own batch status (valid transitions enforced)
- `DELETE /api/batches/:id` — Operator: delete own batch (eligibility rules enforced)

### Orders (Buyer)
- `POST /api/orders` — Create pending pre-order and initialize SSLCommerz payment (returns gateway URL payload)
- `GET /api/orders/my` — Buyer order list
- `GET /api/orders/my/stats` — Buyer order stats
- `GET /api/orders/my/:tranId` — Buyer order detail

### Payments / SSLCommerz
Mounted under both `/api/payment` and `/api/payments`:
- `GET /api/payment/success` — SSLCommerz browser callback (success)
- `POST /api/payment/success` — SSLCommerz browser callback (success)
- `GET /api/payment/fail` — SSLCommerz browser callback (fail)
- `POST /api/payment/fail` — SSLCommerz browser callback (fail)
- `GET /api/payment/cancel` — SSLCommerz browser callback (cancel)
- `POST /api/payment/cancel` — SSLCommerz browser callback (cancel)
- `POST /api/payment/ipn` — SSLCommerz IPN (server-to-server)
- `GET /api/payment/my` — Buyer payment history (authenticated)

### Operator
- `GET /api/operator/stats` — Verified operator dashboard stats
- `GET /api/operator/orders` — Verified operator order list
- `GET /api/operator/orders/details` — Verified operator order details

### Admin
- `GET /api/admin/stats` — Admin dashboard stats
- `GET /api/admin/users` — Admin user list (optional role filter)
- `PATCH /api/admin/users/:id/verify` — Admin verify/unverify operator
- `GET /api/admin/batches` — Admin batch list
- `GET /api/admin/payments` — Admin payment/transaction list
- `GET /api/admin/payment-reviews` — Admin payment review list
- `POST /api/admin/orders/:id/refund` — Admin refund completion action

### AI
- `POST /api/ai/harvest-assistant` — Buyer-only Harvest Assistant (Gemini, server-side)

## Authentication and Role Permissions

### Authentication
- Better Auth handles sign-up/sign-in/session with MongoDB adapter.
- JWT plugin is enabled; protected API routes use Bearer token verification (`Authorization: Bearer <token>`).
- `verifyToken` validates JWT and resolves the user from DB by subject (`sub`) only.

### Roles
- `user` (buyer): can place orders, view own orders/payments, use AI assistant.
- `operator` (farmer group): can manage own batches and view operator stats/orders; verification (`isVerified`) is required for protected operator operations.
- `admin`: can manage crops, verify operators, view admin users/batches/payments/stats, and perform admin refund action.

### Registration/Verification Rules (Verified)
- Public registration role is constrained to `user` or `operator` (admin cannot self-register).
- New operators are created with `isVerified: false`.
- Admin verifies operators via `PATCH /api/admin/users/:id/verify`.

## Installation Instructions

1. Open terminal in `krishihaat-server`.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create `.env` from `.env.example` and fill values locally (do not commit `.env`).
4. Build:
   ```bash
   npm run build
   ```
5. Start:
   ```bash
   npm start
   ```

## Environment Variables

Configure in `krishihaat-server/.env` (values must never be committed). Names below are based on `src/config/env.ts` and `.env.example`.

| Variable | Purpose | Required | Used by |
|---|---|---|---|
| `PORT` | Server port | Optional (default 5000; local example uses 5001) | Express server |
| `NODE_ENV` | `development`/`production`/`test` mode | Optional (default development) | Env/config behavior |
| `MONGODB_URI` | MongoDB connection string | Required for DB-backed runtime | Mongoose/Better Auth |
| `BETTER_AUTH_SECRET` | Better Auth secret (min 32 chars in production) | Required | Better Auth/JWT |
| `BETTER_AUTH_URL` | Backend/public auth base URL | Required | Better Auth/callbacks/origins |
| `CLIENT_URL` | Frontend origin(s), comma-separated supported | Required | CORS/trusted origins/callbacks |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID | Optional (required with secret for Google login) | Better Auth Google provider |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret | Optional (required with ID for Google login) | Better Auth Google provider |
| `SSLCOMMERZ_STORE_ID` | SSLCommerz store ID | Required for real payment flow; required in production | SSLCommerz payment |
| `SSLCOMMERZ_STORE_PASSWORD` | SSLCommerz store password | Required for real payment flow; required in production | SSLCommerz payment |
| `SSLCOMMERZ_IS_SANDBOX` | `true` for sandbox, `false` for live | Required for correct mode (default `true`) | SSLCommerz payment |
| `PAYMENT_CALLBACK_BASE_URL` | Public base URL for SSLCommerz callbacks/IPN | Optional in dev; required in production | SSLCommerz callback/IPN URLs |
| `GEMINI_API_KEY` | Gemini API key (server-only) | Required for AI assistant | Gemini AI module |
| `GEMINI_MODEL` | Gemini model name | Optional (has default in code path/config usage) | Gemini AI module |
| `SEED_ADMIN_EMAIL` | Seed admin email | Optional for runtime; required to run seed as intended | Seed script |
| `SEED_ADMIN_PASSWORD` | Seed admin password | Optional for runtime; required to run seed as intended | Seed script |
| `SEED_OPERATOR_EMAIL` | Seed operator email | Optional for runtime; required to run seed as intended | Seed script |
| `SEED_OPERATOR_PASSWORD` | Seed operator password | Optional for runtime; required to run seed as intended | Seed script |
| `SEED_USER_EMAIL` | Seed buyer email | Optional for runtime; required to run seed as intended | Seed script |
| `SEED_USER_PASSWORD` | Seed buyer password | Optional for runtime; required to run seed as intended | Seed script |
| `TRUST_PROXY` | Set to `1` when behind one reverse proxy | Optional | Express trust proxy |

**Notes:**
- Keep secrets server-side only. Never commit `.env` or secret values.

## NPM Packages Used

### Runtime Dependencies
- `@google/genai` — Google Gemini API client (server-side AI assistant)
- `better-auth` — Authentication/session/JWT integration
- `express` — HTTP API framework
- `mongodb` — MongoDB driver (used by Better Auth adapter)
- `mongoose` — MongoDB ODM/models
- `zod` — Environment/request validation

### Development Dependencies
- `@types/express` — TypeScript types for Express
- `@types/node` — TypeScript types for Node.js
- `@typescript-eslint/eslint-plugin` — TypeScript ESLint rules
- `@typescript-eslint/parser` — TypeScript ESLint parser
- `eslint` — Linting
- `typescript` — TypeScript compiler

## Development and Production Commands

From `krishihaat-server/package.json`:

- `npm run dev` — Build and run server (`tsc` then `node --env-file-if-exists=.env dist/server.js`)
- `npm run build` — Compile TypeScript (`tsc -p tsconfig.json`)
- `npm start` — Run compiled server (`node --env-file-if-exists=.env dist/server.js`)
- `npm run seed` — Build and run idempotent seed script
- `npm run typecheck` — TypeScript type check (`tsc --noEmit`)
- `npm run lint` — ESLint for `src/**/*.ts`

### Test Command (Node test runner)
- `node --test tests/*.mjs` (runs compiled-test JS/MJS files under `tests/`; see Known Limitations)

## MongoDB Setup

1. Create a MongoDB database (local MongoDB or MongoDB Atlas).
2. Set `MONGODB_URI` in `krishihaat-server/.env`.
3. Start the server; Mongoose connects during bootstrap.
4. Run `npm run seed` after env vars are configured to seed demo data.

The application uses Mongoose models/collections for domain data (users/crops/batches/orders/payments) and Better Auth collections managed by the adapter.

## Better Auth Configuration

- Configured in `src/config/auth.ts` using `betterAuth(...)` + `mongodbAdapter(...)`.
- Email/password auth enabled (`autoSignIn: true`).
- Google provider is enabled only when both Google credentials are configured.
- Additional user fields: `role`, `phone`, `district`, `address`, `farmName`, `isVerified`.
- Trusted origins/CORS are derived from configured client URL(s).
- Production auth/payment config validation is enforced by env checks.

## SSLCommerz Sandbox and Production Setup

**Active payment provider:** SSLCommerz.

### Sandbox
- Set `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` (sandbox credentials).
- Keep `SSLCOMMERZ_IS_SANDBOX=true`.
- Set `BETTER_AUTH_URL` / `PAYMENT_CALLBACK_BASE_URL` to a publicly reachable server URL if SSLCommerz callbacks/IPN must reach your machine.

### Production
- Set valid live SSLCommerz credentials.
- Set `SSLCOMMERZ_IS_SANDBOX=false`.
- Set `PAYMENT_CALLBACK_BASE_URL` to a valid public HTTPS URL (required in production).
- Use HTTPS production URLs for auth/client config.

### Payment Flow (Implemented)
1. Buyer creates order (`POST /api/orders`).
2. Server validates order data, calculates amount server-side, creates pending/unpaid order, initializes SSLCommerz session.
3. Server returns gateway URL; client redirects buyer to SSLCommerz.
4. SSLCommerz calls success/fail/cancel callback endpoints (and IPN endpoint for server-to-server notification).
5. Server validates transaction (val_id/tran_id/amount/currency) before confirming payment/order state.
6. Payment/order records are updated with idempotent/safe handling for duplicate callbacks.

**Important:** Real SSLCommerz sandbox end-to-end payment flow is **not verified** in this workspace because sandbox credentials were not configured.

## Gemini AI Configuration

- Server-only Gemini integration (`src/modules/ai/*`).
- Configure `GEMINI_API_KEY` and `GEMINI_MODEL` in server `.env`.
- Client calls server endpoint `POST /api/ai/harvest-assistant`; client never calls Gemini directly.
- Do not expose Gemini keys in frontend env vars.

## Deployment Instructions (Student Deployment Pending)

Student deployment has not been completed. If deploying:

1. Deploy backend to a Node-compatible host (e.g., Render/Railway/Fly/VM).
2. Provision MongoDB (e.g., Atlas) and set `MONGODB_URI`.
3. Set all required server env vars in host secret manager (no `.env` commit).
4. Set `BETTER_AUTH_URL` to deployed backend URL and `CLIENT_URL` to deployed frontend URL.
5. Set SSLCommerz sandbox/live credentials and callback base URL appropriately.
6. Build and start (`npm run build`, `npm start`).
7. Run `npm run seed` once on target DB after env setup.
8. Verify `GET /api/health`, auth, CORS/trusted origins, and payment callbacks on deployed URLs.

## Known Limitations / Unverified Items

- **Student Live URL:** PENDING — Student deployment not completed.
- **Admin demo credentials (student submission):** PENDING.
- Real SSLCommerz sandbox end-to-end flow is **UNTESTED/BLOCKED** in this workspace (SSLCommerz sandbox credentials not configured).
- Google sign-in requires valid Google OAuth credentials and correct redirect/origin setup.
- Gemini requires valid API key/model and quota; behavior depends on external API availability.
- The integration test `tests/payment.reservation.integration.test.mjs` requires an isolated MongoDB database named `krishihaat_sandbox`. It has not been successfully executed because the required isolated database URI was unavailable.
- Do not claim all tests passed. (Latest local verification reported: 218 passed / 1 not executed for the sandbox-only integration test.)
- Deployed production behavior (CORS, callback reachability, private-route reload, real SSLCommerz flow) is externally unverified until student deployment is completed.

## Seeded Image Sources / Licence

Seed/demo crop and batch images use real photographs from Unsplash and Wikimedia Commons. No AI-generated images, illustrations, cartoons, 3D renders, watermarks, or placeholders are used for seeded crop/batch images.

- Unsplash images: Unsplash License (free to use). https://unsplash.com/license
- Wikimedia Commons fish images: per-file licenses listed below; attribution/share-alike requirements followed as stated on each file page.

Unsplash seeded image URLs (non-fish crop/batch records):

| Use | Name | Image URL |
|---|---|---|
| Crop | Himsagar Mango | https://images.unsplash.com/photo-1553279768-865429fa0078?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Summer Tomato | https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Aman Rice | https://images.unsplash.com/photo-1536304993881-ff6e9eefa2a6?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Deshi Potato | https://images.unsplash.com/photo-1518977676601-b53f82aba655?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Katra Litchi | https://images.unsplash.com/photo-1622206151226-18ca2c9ab4a1?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Dry Red Chilli | https://images.unsplash.com/photo-1583119022894-919a68a3d0e3?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Mustard Honey | https://images.unsplash.com/photo-1587049352846-4a222e784d38?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Miniket Rice | https://images.unsplash.com/photo-1516684732162-798a0062be99?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Nazirshail Rice | https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Kataribhog Rice | https://images.unsplash.com/photo-1596560548464-f010549b84d7?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | BRRI Dhan28 Rice | https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Red Onion | https://images.unsplash.com/photo-1618512496248-a07fe83aa8cb?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Potato | https://images.unsplash.com/photo-1518977676601-b53f82aba655?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Tomato | https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Brinjal | https://images.unsplash.com/photo-1615484477778-ca3b77940c25?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Cauliflower | https://images.unsplash.com/photo-1568584711075-3d021a7c3ca3?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Cabbage | https://images.unsplash.com/photo-1594282486552-05b4d80fbb9f?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Carrot | https://images.unsplash.com/photo-1598170845058-32b9d6a5da37?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Cucumber | https://images.unsplash.com/photo-1449300079323-02e209d9d3a6?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Green Chili | https://images.unsplash.com/photo-1583119022894-919a68a3d0e3?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Pumpkin | https://images.unsplash.com/photo-1570586437263-ab629fccc818?auto=format&fit=crop&w=1200&h=800&q=80 |
| Crop | Okra | https://images.unsplash.com/photo-1425543103986-22abb7d7e8d2?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Rajshahi Himsagar Mango - Early Harvest | https://images.unsplash.com/photo-1605027990121-cbae9e0642df?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Rajshahi Himsagar Mango - Family Pack | https://images.unsplash.com/photo-1601493700631-2b16ec4b4716?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Bogura Summer Tomato - Morning Pick | https://images.unsplash.com/photo-1592924357228-91a4daadcfea?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Naogaon Aman Rice - New Season | https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Munshiganj Deshi Potato - Field Lot | https://images.unsplash.com/photo-1590165482129-1b8b27698780?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Dinajpur Katra Litchi - Orchard Batch | https://images.unsplash.com/photo-1622206151226-18ca2c9ab4a1?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Barishal Mustard Honey - Winter Collection | https://images.unsplash.com/photo-1471943311424-646960669fbc?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Jashore Dry Red Chilli - Sorted Lot | https://images.unsplash.com/photo-1601648764658-cf37e8c89b70?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Rajshahi Himsagar Mango - Dispatched Batch | https://images.unsplash.com/photo-1591073113125-e46713c829ed?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Barishal Mustard Honey - Delivered Batch | https://images.unsplash.com/photo-1558642452-9d2a7deb7f62?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Sherpur Miniket Rice - Clean Grain Lot | https://images.unsplash.com/photo-1516684732162-798a0062be99?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Naogaon Nazirshail Rice - Aromatic Batch | https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Dinajpur Kataribhog Rice - Fragrant Harvest | https://images.unsplash.com/photo-1596560548464-f010549b84d7?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Kushtia BRRI Dhan28 Rice - Parboiled Lot | https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Pabna Red Onion - Field Fresh Lot | https://images.unsplash.com/photo-1618512496248-a07fe83aa8cb?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Joypurhat Potato - Winter Harvest | https://images.unsplash.com/photo-1518977676601-b53f82aba655?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Jashore Tomato - Ripe Field Batch | https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Narsingdi Brinjal - Fresh Morning Lot | https://images.unsplash.com/photo-1615484477778-ca3b77940c25?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Tangail Cauliflower - Winter Field Lot | https://images.unsplash.com/photo-1568584711075-3d021a7c3ca3?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Rangpur Cabbage - Green Harvest | https://images.unsplash.com/photo-1594282486552-05b4d80fbb9f?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Manikganj Carrot - Sweet Winter Batch | https://images.unsplash.com/photo-1598170845058-32b9d6a5da37?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Comilla Cucumber - Fresh Field Batch | https://images.unsplash.com/photo-1449300079323-02e209d9d3a6?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Bogra Green Chili - Fresh Spice Lot | https://images.unsplash.com/photo-1583119022894-919a68a3d0e3?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Gazipur Pumpkin - Mature Harvest Lot | https://images.unsplash.com/photo-1570586437263-ab629fccc818?auto=format&fit=crop&w=1200&h=800&q=80 |
| Batch | Mymensingh Okra - Tender Green Batch | https://images.unsplash.com/photo-1425543103986-22abb7d7e8d2?auto=format&fit=crop&w=1200&h=800&q=80 |

Wikimedia Commons fish images (exact-species, real photographs; per-file attribution/licence):

| Fish name | Scientific name | Wikimedia Commons file page URL | Direct image URL | Author | Licence name | Licence URL |
|---|---|---|---|---|---|---|
| Rui Fish (River Fish / Rui) | Labeo rohita | https://commons.wikimedia.org/wiki/File:Labeo_rohita.JPG | https://upload.wikimedia.org/wikipedia/commons/d/d1/Labeo_rohita.JPG | Khalid Mahmood | CC BY-SA 4.0 | https://creativecommons.org/licenses/by-sa/4.0 |
| Katla Fish | Gibelion catla (Catla catla) | https://commons.wikimedia.org/wiki/File:Catla_catla_India.jpg | https://upload.wikimedia.org/wikipedia/commons/3/38/Catla_catla_India.jpg | Siddharth Dasgupta | CC BY 3.0 | https://creativecommons.org/licenses/by/3.0 |
| Hilsa Fish | Tenualosa ilisha | https://commons.wikimedia.org/wiki/File:Tenualosa_ilisha_(%E0%A6%87%E0%A6%B2%E0%A6%BF%E0%A6%B6),_taken_from_Chandpur_Fish_Market_(4).jpg | https://upload.wikimedia.org/wikipedia/commons/2/26/Tenualosa_ilisha_%28%E0%A6%87%E0%A6%B2%E0%A6%BF%E0%A6%B6%29%2C_taken_from_Chandpur_Fish_Market_%284%29.jpg | Nahid Sultan | CC BY-SA 4.0 | https://creativecommons.org/licenses/by-sa/4.0 |
| Pangas Fish | Pangasianodon hypophthalmus | https://commons.wikimedia.org/wiki/File:Pangasianodon_hypophthalmus_in_Dong_Nai_river,_Vietnam.png | https://upload.wikimedia.org/wikipedia/commons/4/48/Pangasianodon_hypophthalmus_in_Dong_Nai_river%2C_Vietnam.png | Tr����ng Minh Kh���i | CC0 1.0 | http://creativecommons.org/publicdomain/zero/1.0/deed.en |
| Tilapia Fish | Oreochromis niloticus | https://commons.wikimedia.org/wiki/File:Oreochromis-niloticus-Nairobi.JPG | https://upload.wikimedia.org/wikipedia/commons/b/b3/Oreochromis-niloticus-Nairobi.JPG | Bj��rn Christian T��rrissen | CC BY-SA 3.0 | https://creativecommons.org/licenses/by-sa/3.0 |
| Koi Fish | Anabas testudineus | https://commons.wikimedia.org/wiki/File:Anabas_testudineus.png | https://upload.wikimedia.org/wikipedia/commons/f/f0/Anabas_testudineus.png | Sahat Ratmuangkhwang (https://www.fishbase.se/photos/PicturesSummary.php?resultPage=1&ID=495&what=species&showAll=yes) | CC BY 3.0 | https://creativecommons.org/licenses/by/3.0 |
| Shing Fish | Heteropneustes fossilis | https://commons.wikimedia.org/wiki/File:Heteropneustes_fossilis_(Stinging_catfish).jpg | https://upload.wikimedia.org/wikipedia/commons/5/5a/Heteropneustes_fossilis_%28Stinging_catfish%29.jpg | Salil Kumar Mukherjee | CC BY-SA 4.0 | https://creativecommons.org/licenses/by-sa/4.0 |
| Pabda Fish | Ompok pabda | https://commons.wikimedia.org/wiki/File:Ompok_pabda_20020400.jpg | https://upload.wikimedia.org/wikipedia/commons/7/7d/Ompok_pabda_20020400.jpg | Biswarup Ganguly | CC BY 3.0 | https://creativecommons.org/licenses/by/3.0 |

Notes:
- Fish images were selected from Wikimedia Commons file pages that identify the exact species. No visually-close/species-uncertain stock photo was used.
- CC BY/CC BY-SA images retain author and licence attribution as listed above; CC BY-SA files remain share-alike under their stated licence when reused/adapted. CC0 has no attribution requirement but source is documented.

Public page Unsplash images (design Pass 2; Unsplash License, https://unsplash.com/license):

| Usage | Direct image URL |
|---|---|
| Home hero (farm field) | https://images.unsplash.com/photo-1500937386664-56d1dfef3854?auto=format&fit=crop&w=1600&h=1200&q=80 |
| Home seasonal story (harvest produce) | https://images.unsplash.com/photo-1464226184884-fa280b87c399?auto=format&fit=crop&w=1200&h=1500&q=80 |
| Home seasonal story (farmer/produce) | https://images.unsplash.com/photo-1595855759920-86582396756a?auto=format&fit=crop&w=900&h=700&q=80 |
| Home/About farm story (farmer in field) | https://images.unsplash.com/photo-1523741543316-beb7fc7023d8?auto=format&fit=crop&w=1200&h=1500&q=80 |
| About page farm story (harvest carry) | https://images.unsplash.com/photo-1605000797499-95a51c5269ae?auto=format&fit=crop&w=1200&h=1500&q=80 |
| About page field rows | https://images.unsplash.com/photo-1574943320219-553eb213f72d?auto=format&fit=crop&w=1200&h=900&q=80 |
| Harvest Batches header (fresh vegetable/produce crates) | https://images.unsplash.com/photo-1464226184884-fa280b87c399?auto=format&fit=crop&w=1600&q=80 |

UI auth page image (Unsplash License, https://unsplash.com/license): https://images.unsplash.com/photo-1464226184884-fa280b87c399?auto=format&fit=crop&w=1600&q=80 (fresh farm produce crates)
