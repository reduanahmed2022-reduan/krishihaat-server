# KrishiHaat Server

Backend API for KrishiHaat â€” a crop pre-order platform connecting farmer groups (operators) with buyers in Bangladesh.

## Overview

- Node.js + Express + TypeScript API
- MongoDB + Mongoose data models
- Better Auth (email/password + Google sign-in) with MongoDB adapter
- SSLCommerz Hosted Checkout (sandbox) as the active payment provider; Stripe code kept as legacy reference (not active)
- Gemini AI assistant endpoint (server-side only)
- Role-based access: `user`, `operator`, `admin`

## Tech Stack

- Runtime: Node.js, Express 5, TypeScript
- Database: MongoDB (Mongoose)
- Auth: Better Auth (`better-auth`) with JWT plugin
- Validation: Zod
- Security: Helmet, CORS, cookie-based session handling
- Payments: SSLCommerz Hosted Checkout (server-side session init + Order Validation API verification + IPN/callback handling, sandbox by default)
- AI: Google Gemini via `@google/genai` (server-side only)

## Setup / Run

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create `krishihaat-server/.env` from `.env.example` and fill values locally (never commit `.env`).
3. Build:
   ```bash
   npm run build
   ```
4. Start (production-style local run):
   ```bash
   npm start
   ```
5. Dev (build + run):
   ```bash
   npm run dev
   ```

## Environment Variables (names only)

Configure these in `krishihaat-server/.env` (values must not be committed):

- `PORT`
- `NODE_ENV`
- `MONGODB_URI`
- `BETTER_AUTH_SECRET`
- `BETTER_AUTH_URL`
- `CLIENT_URL`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `SSLCOMMERZ_STORE_ID`
- `SSLCOMMERZ_STORE_PASSWORD`
- `SSLCOMMERZ_IS_SANDBOX=true` (keep true for development/sandbox; live only in explicit production config)
- `PAYMENT_CALLBACK_BASE_URL` (optional public base URL for callbacks/IPN; defaults to BETTER_AUTH_URL)
- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (legacy only; not required for active SSLCommerz checkout)
- `GEMINI_API_KEY`
- `GEMINI_MODEL`
- `SEED_ADMIN_EMAIL`
- `SEED_ADMIN_PASSWORD`
- `SEED_OPERATOR_EMAIL`
- `SEED_OPERATOR_PASSWORD`
- `SEED_USER_EMAIL`
- `SEED_USER_PASSWORD`

## Seed

Run the idempotent seed:

```bash
npm run seed
```

What the seed does (idempotent upserts; safe to run multiple times):
- Creates/ensures 1 Admin, 1 verified Operator, and 1 User from `SEED_ADMIN_*`, `SEED_OPERATOR_*`, `SEED_USER_*` env vars.
- Creates/ensures a second verified operator for realistic marketplace data (no password exposed/committed).
- Creates/ensures at least 8 active crop categories.
- Creates/ensures 10+ harvest batches (open/available, sold-out open with `availableKg=0`, dispatched, delivered).
- Creates/ensures a few paid orders with matching `VALID` payment records.
- Reconciles seeded batch `availableKg` from paid confirmed/dispatched/delivered order quantities.

Seed safety:
- Uses Better Auth sign-up/password hashing flow for auth users (no plain-text password storage).
- Admin role and operator verification are set only by controlled server-side seed logic.
- Does not print/log/commit secret values.

## Auth / Roles / Key API Endpoints

### Auth (Better Auth)
- `POST /api/auth/sign-up/email` (Better Auth)
- `POST /api/auth/sign-in/email` (Better Auth)
- `POST /api/auth/sign-out` (Better Auth)
- `GET /api/auth/get-session` (Better Auth)
- Google social sign-in via Better Auth (requires configured Google credentials)

### App endpoints
- `GET /api/health`
- `GET /api/users/me`, `PATCH /api/users/me` (authenticated profile)
- `GET /api/crops` / `GET /api/crops/:id` (public)
- `POST /api/crops`, `PATCH /api/crops/:id`, `DELETE /api/crops/:id` (admin)
- `GET /api/batches` / `GET /api/batches/:id` (public)
- `GET /api/batches/my` (verified operator)
- `GET /api/batches/:id/orders` (verified operator, own batch)
- `POST /api/batches` (verified operator)
- `PATCH /api/batches/:id` (verified operator, own open batch)
- `PATCH /api/batches/:id/status` (verified operator, own batch; valid transitions)
- `DELETE /api/batches/:id` (verified operator, own batch; eligibility rules apply)
- `POST /api/orders` (buyer; creates pending order and returns SSLCommerz GatewayPageURL)
- `GET /api/orders/my`, `GET /api/orders/my/stats`, `GET /api/orders/my/:tranId` (buyer)
- POST /api/payment/success / POST /api/payment/fail / POST /api/payment/cancel (SSLCommerz browser callbacks; also mounted under /api/payments/*)
- POST /api/payment/ipn (SSLCommerz IPN; server-to-server, validated via Order Validation API)
- `GET /api/payment/my` (buyer payment history)
- `GET /api/operator/stats` (operator)
- `GET /api/admin/stats` (admin)
- `GET /api/admin/users` (admin, optional `role` filter)
- `PATCH /api/admin/users/:id/verify` (admin; operator verification toggle)
- `GET /api/admin/batches` (admin)
- `GET /api/admin/payments` (admin)
- `POST /api/ai/harvest-assistant` (buyer-only, server-side Gemini; real open-batch context only)

## SSLCommerz Sandbox / Live Notes

- Payment amounts are calculated server-side (never trusted from client).
- Success callback validates payment with SSLCommerz (val_id/tran_id/amount/currency) before confirming order/payment state; fail/cancel callbacks update pending orders safely.
- Idempotency/race-safe guards are applied for duplicate callbacks/validation.
- `SSLCOMMERZ_IS_SANDBOX=true` keeps the integration in sandbox mode (the development default); production requires `false` and rejects sandbox mode at startup.
- **Honest status:** real SSLCommerz sandbox end-to-end payment flow is **UNTESTED/BLOCKED in this workspace** because `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` are empty. The code wiring is present, but live sandbox confirmation requires valid credentials.

## Gemini Setup / Server-Side Key Rule

- Gemini is called only from the server (`POST /api/ai/harvest-assistant`).
- `GEMINI_API_KEY` and `GEMINI_MODEL` are server env vars only; the key must never be exposed to the client.
- The client calls the server endpoint; it does not call Gemini directly.
- Current workspace status: Gemini env names are configured locally (values not reported). Real Gemini API calls were verified during Phase 9 QA (HTTP 200) using the configured model.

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
| Pangas Fish | Pangasianodon hypophthalmus | https://commons.wikimedia.org/wiki/File:Pangasianodon_hypophthalmus_in_Dong_Nai_river,_Vietnam.png | https://upload.wikimedia.org/wikipedia/commons/4/48/Pangasianodon_hypophthalmus_in_Dong_Nai_river%2C_Vietnam.png | TrÆ°Æ¡ng Minh Kháº£i | CC0 1.0 | http://creativecommons.org/publicdomain/zero/1.0/deed.en |
| Tilapia Fish | Oreochromis niloticus | https://commons.wikimedia.org/wiki/File:Oreochromis-niloticus-Nairobi.JPG | https://upload.wikimedia.org/wikipedia/commons/b/b3/Oreochromis-niloticus-Nairobi.JPG | BjÃ¸rn Christian TÃ¸rrissen | CC BY-SA 3.0 | https://creativecommons.org/licenses/by-sa/3.0 |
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

## Deployment Preparation (no deployment performed)

- Backend can be deployed to a Node-compatible host (e.g., Render/Railway/Fly/VM) with MongoDB Atlas or managed MongoDB.
- Set all env vars by name (above) in the host's secret manager; do not commit `.env`.
- Set `BETTER_AUTH_URL` to the deployed server URL and `CLIENT_URL` to the deployed client URL.
- Configure Stripe test keys locally (`STRIPE_SECRET_KEY`, and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` in client). Never commit real keys.
- Run `npm run build` then `npm start` (or equivalent process manager).
- Run `npm run seed` once against the target DB after env vars are configured.
- Do not expose Gemini key to client; keep `GEMINI_API_KEY` server-only.

## Known Limitations / Pending Manual Steps

- Real Stripe sandbox end-to-end test requires local Stripe sandbox test keys (7-day expiry). Do not claim payment success without a real test.
- Live deployment was not performed.

## Repositories
- Client: https://github.com/reduanahmed2022-reduan/krishihaat-client
- Server: https://github.com/reduanahmed2022-reduan/krishihaat-server
- Google sign-in requires valid Google OAuth credentials and correct redirect/origin configuration.
- Final submission should confirm deployed env vars and run seed on the deployed database.

UI auth page image (Unsplash License, https://unsplash.com/license): https://images.unsplash.com/photo-1464226184884-fa280b87c399?auto=format&fit=crop&w=1600&q=80 (fresh farm produce crates)


