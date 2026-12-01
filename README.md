# RIVELUNE

**Style for every side of you.**

## Project status

Phases 1–16 establish the storefront, browser-persisted shopping preview,
PostgreSQL-backed catalogue, protected admin dashboard, optional Cloudinary product
image uploads, guest checkout, manual wallet payments, shipping configuration,
order management, and persistent light/dark themes. When published products
are available, homepage highlights and Complete the Look use live catalogue
images; illustrative preview content remains when the live catalogue is empty
or unavailable. Checkout creates database-backed orders and reserves
inventory atomically. Cash on delivery and manually verified Easypaisa and
JazzCash transfers are supported; no card or online-gateway processing is
implemented.

Phase 16 adds tenant registration and company storefront branding, store-owner
and administrator access, platform-level company and subscription management,
and tenant-specific shopping storage. Subscription records are billing-ready
metadata only: no payment processor is connected. Owner invitations are
created as one-time links for manual secure delivery; no email service is
configured. DNS, wildcard routing, and TLS for subdomains/custom domains remain
hosting responsibilities.

### Existing project

- `src/main.jsx` mounts the React application in `StrictMode`.
- `src/App.jsx` composes the storefront homepage from reusable components in
  `src/components/`.
- `src/router.jsx` defines the shared storefront routes for the homepage, Shop
  All, Men, Women, and product detail pages.
- `src/components/ProductListing.jsx` provides catalogue search, filters, and
  sorting; `src/components/ProductDetailPage.jsx` and
  `src/components/ProductGallery.jsx` render product information, variants,
  stock labels, and image galleries.
- `src/context/ShoppingContext.jsx` provides localStorage-backed cart,
  wishlist, and recently viewed state. Checkout revalidates catalogue prices,
  coupons, shipping, and stock on the server before creating an order.
- `src/services/catalogApi.js` provides the Vite-configured catalogue API
  client and adapts API products to the storefront component model.
- `server/src/` contains the separate Express API app, configuration, health
  route, controllers, validation, security, database pool, and error
  middleware. It   exposes public catalogue endpoints and protected admin authentication,
  dashboard, catalogue, inventory, order, payment-verification, and shipping
  configuration endpoints.
- `server/migrations/` contains versioned, checksummed schema migrations.
  Migration `002_admin_sessions` adds revocable admin sessions without
  modifying the original schema migration. Migration
  `003_product_image_metadata` adds nullable storage metadata to the existing
  product image table. Migration `004_guest_checkout` adds the order country
  code and idempotency records. Migration `005_payment_order_management` adds
  wallet payment settings, payment history, order notes, and delivery estimate
  snapshots. The development seed contains safe sample categories, draft
  products, variants, and inventory. Migration `008_company_store_tenancy`
  adds company records, tenant ownership columns, and owner/admin invitations;
  migration `009_subscriptions` adds plan and subscription metadata; migration
  `010_newsletter_subscribers` adds company-scoped newsletter subscriptions.
- `src/components/admin/` and `src/styles/admin.css` provide a separate,
  responsive, RIVELUNE-branded admin interface. The customer storefront layout
  is unchanged.
- `src/styles/storefront.css` contains responsive storefront component styles;
  `src/styles/catalogue.css` contains catalogue and product-page styles;
  `src/index.css` defines the Tailwind theme tokens and global baseline.
- `src/data/demoProducts.js` contains clearly labeled illustrative products and
  PKR demo prices. Product and editorial photography currently loads from
  Unsplash image URLs.
- `public/favicon.svg` and `index.html` carry RIVELUNE branding and metadata.
- `vite.config.js` configures Tailwind, React, and the React Compiler.
- `package.json` and `package-lock.json` are present. `node_modules/` is
  installed. The project is JavaScript (`"type": "module"`).
- Root `.env.example` documents the public `VITE_API_BASE_URL` setting. It
  contains no server or database credentials.
- The workspace does not currently have a Git repository initialized.

### Dependencies and baseline checks

Declared runtime dependencies are React and React DOM (`19.3.1`). The separate
server package uses Express, `pg`, dotenv, Zod, bcryptjs, Helmet, CORS,
express-rate-limit, Cloudinary, Multer, and `file-type`. Development
dependencies include Vite (`8.3.8` installed),
the React Vite plugin, the Babel React Compiler setup, React type declarations,
and Oxlint. The installed environment is Node `22.17.0` and npm `10.9.2`.

React, Vite, Tailwind CSS, React Router, and lint tooling are available. The
Express API is configured with environment validation, CORS allowlisting,
Helmet, JSON limits, and rate limiting. PostgreSQL is the current persistence
backend; live Neon connectivity has not yet been verified. The Phase 10
migration adds the `admin_sessions` table. Phase 11 adds
Cloudinary uploads, optional until server credentials are configured, and
accepts only Cloudinary image references scoped to the same product. Phase 12 adds guest COD
orders and privacy-safe tracking. The development seed's three products remain
drafts, so checkout needs a published live product to place an order.

Baseline checks passed:

- `npm run build`
- `npm run lint`

### Proposed architecture

- **Frontend:** Keep the existing Vite app. Use React Router for customer
  routes, shared storefront components, and a separate `/admin` route group.
  Centralize design tokens and responsive styles; keep API access in small
  frontend service modules.
- **Backend:** Add a separate `server/` Node/Express application exposing
  versioned REST endpoints. Organize it by configuration, middleware, routes,
  request validation, business services, and database access.
- **Database:** Use PostgreSQL migrations for schema changes and parameterized
  queries through a connection pool. Keep product variants and inventory,
  orders and order items, payments and private payment proofs, and order
  status history as separate persisted records. Recheck price, discounts,
  shipping, and stock on the server when placing orders.
- **Security and uploads:** Read secrets from server-side environment
  variables. Protect admin APIs with server-validated authentication and
  HTTP-only cookies. Keep wallet receipts in private storage; use an image
  service such as Cloudinary only for public product imagery. A receipt must
  never mark a wallet payment as paid without admin verification.
- **Payments:** Support COD and manually verified Easypaisa/JazzCash transfers
  only. Do not collect card details or wallet PINs/OTPs.
- **Testing and delivery:** Add focused frontend/backend tests as the
  corresponding behavior is implemented. Set up Git and deployment only in
  the later delivery phase, with external actions requiring approval.

### Development sequence

1. **Inspection and architecture — complete:** document the starter, baseline,
   and proposed structure.
2. **Frontend foundations — complete:** configure Tailwind and React Router,
   establish the initial route, and preserve the starter screen.
3. **Design system and homepage — complete:** add the RIVELUNE visual
   foundation, responsive editorial homepage, and clearly identified demo data.
4. **Catalogue and product pages — complete:** add Shop All, Men, and Women
   collections, product details, search, filters, sorting, image galleries,
   and size/colour selection over clearly labeled demo inventory.
5. **Shopping — complete:** add cart, wishlist, recently viewed products,
   recommendations, and localStorage persistence for this browser preview.
6. **Backend and APIs — complete:** add the separate Express app, health
   endpoint, validation middleware, security settings, and API error handling.
7. **PostgreSQL — complete:** add a reusable pool, checksummed migrations, initial
    relational schema, and development seed data.
8. **Product catalogue API — complete:** serve active categories and products
    from PostgreSQL with validated filters, sorting, pagination, and variant stock.
9. **Frontend catalogue integration — complete:** connect catalogues and
    product details to PostgreSQL-backed API data while retaining local shopping
    features and explicitly labeled legacy demo items.
10. **Admin — initial product management complete:** add protected
   authentication, product/category management, image references, variants,
   and inventory.
11. **Product image uploads:** add authenticated Cloudinary product uploads.
12. **Guest checkout and order registration:** persist COD orders, validate
   shipping and coupons, protect inventory, track guest orders, and show orders
   in the admin dashboard.
13. **Payments and order management — complete:** add manually verified wallet
   transfers and private receipts, shipping configuration, and order status
   management.
14. **Theme and visual refinement — complete:** add persistent light/dark
    themes for storefront and administration, with system preference support,
    no-flash initialization, accessible controls, and responsive visual
    refinements.
15. **Security and testing:** continue verifying authorization, input
    handling, inventory safety, uploads, rate limits, and key user flows.
16. **GitHub and deployment:** prepare repository and deployment after
    approval.

### Phase 3 changes

- Replaced the Vite demo screen with an editorial RIVELUNE homepage built from
  reusable navigation, collection, product, newsletter, and footer components.
- Added responsive layouts, a restrained neutral/clay palette, serif-led
  typography, focus states, reduced-motion support, and mobile navigation.
- Added illustrative product data priced in PKR. Product cards do not claim to
  be purchasable; there is no cart, checkout, or backend in this phase.
- The original newsletter preview was later replaced with a working,
  company-scoped subscription form. Addresses are normalized and stored in
  PostgreSQL; no confirmation email is sent.
- Added brand page metadata and a RIVELUNE favicon.

### Phase 4 changes

- Added shared storefront routing for Shop All, Men, Women, and product detail
  pages while preserving the homepage and shared navigation/footer.
- Expanded the separately organized demo catalogue with product descriptions,
  SKUs, fabrics, fits, care notes, image galleries, colours, sizes, variant
  stock, and PKR prices.
- Added clickable product cards, gallery thumbnails, selectable size and colour
  variants, and in-stock, low-stock, and out-of-stock labels.
- Added responsive catalogue search, category/price/size/colour/availability
  filters, sorting by newest and price, and a mobile filter drawer.
- Kept every product and stock value explicitly illustrative; no cart, checkout,
  payment, database, or backend functionality was added.
- Verified the production build and lint checks. Browser checks covered product
  search, sorting, filters, collection routes, product-card navigation, image
  gallery and variant selection, and the mobile filter panel.

### Phase 5 changes

- Added required size/colour selection and stock checks before a demo variant
  can be added to the cart. Cart lines preserve the product and variant
  snapshot, quantity, unit price, and optional item note.
- Added a responsive cart with quantity controls, remove actions, exact line
  subtotals, and cart subtotal. Quantities cannot exceed the selected demo
  variant's available stock.
- Added wishlist actions on product cards and product pages, plus a wishlist
  page where customers can choose a variant, remove a saved product, or move an
  available variant to the cart.
- Added localStorage persistence for the cart, wishlist, and most recently
  viewed product pages, along with an explicit notice if browser storage fails.
- Added curated “Complete the look” recommendations and a clearly illustrative
  bundle offer. No bundle discount is applied, and checkout/payment/order
  processing remains out of scope.
- Verified build and lint checks. Browser testing covered variant selection,
  unavailable stock, cart quantity limits and removal, notes, subtotal math,
  refresh persistence, wishlist move-to-cart, recent views, and responsive
  layouts.

### Phase 6 changes

- Added the standalone `server/` Node.js package with development, production,
  and test scripts. The frontend package remains separate.
- Added `GET /api/health`, API 404 responses, centralized JSON error handling,
  and reusable Zod-based request validation.
- Added dotenv configuration validation, strict configurable frontend-origin
  CORS, Helmet security headers, a 10 KB JSON body limit, and API rate limiting.
- Added a safe `server/.env.example` and ignore rules for nested dependencies
  and environment secrets. No database credentials or connection were added.
- Added automated API tests for health, unknown routes, rejected CORS origins,
  and request validation.

#### Backend setup and startup

Requires Node.js 20.19+ or 22.12+.

```powershell
cd server
Copy-Item .env.example .env
npm install
npm run dev
```

The API listens on `http://127.0.0.1:3000` by default. Check it with:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/health
```

Use `npm start` for the non-watch server and `npm test` for backend tests. From
the project root, equivalent shortcuts are `npm run server:dev`,
`npm run server:start`, and `npm run server:test`. Set `FRONTEND_ORIGINS` to
the exact comma-separated frontend origins when changing Vite's port or
configuring a production deployment.

### Phase 7 changes

- Added a validated, lazy PostgreSQL connection pool using the official `pg`
  driver. `DATABASE_URL` is validated as a PostgreSQL URL; an absent setting
  lets the API start and report the database as unavailable.
- Extended `GET /api/health` to report only `available` or `unavailable`.
  An unavailable database returns HTTP 503 with a degraded status; credentials
  and connection details are not returned. Connection logs include only a
  safe error code.
- Added a checksum-tracked migration runner and an initial PostgreSQL schema for
  admins, catalog, variants and inventory, orders and payment metadata, coupons,
  shipping, reviews, restock requests, enquiries, status history, and audit
  logs. Money uses `DECIMAL`; stock uses integer columns.
- The migration runner executes migrations transactionally with a PostgreSQL
  advisory lock and SHA-256 checksum verification. Failed migrations roll back;
  development seeding also runs transactionally.
- Added a separate, manually invoked development seed. It runs only when
  `NODE_ENV=development`, creates 12 draft sample clothing products with
  product-specific colors, sizes, variants, and stock, and uses no-op/ignore
  inserts so it does not overwrite existing records. It does not assign
  placeholder images; upload real product images through the admin editor.
  No default admin is created; bcryptjs hashing helpers are available for
  later admin authentication.
- Tests use mocked database connections and include health responses for both
  database states, configuration validation, connection failure handling,
  migration tracking/checksums, schema statement generation, seed safeguards,
  and password hashing.

#### PostgreSQL setup, migrations, and seed

Create or select a PostgreSQL database for development, then configure its
connection URL in the ignored `server/.env` file. Start from the example
without committing real credentials:

```powershell
cd server
Copy-Item .env.example .env
```

Set `DATABASE_URL` to the PostgreSQL connection URL for that development
database. The `.env` file is ignored by Git. Run migrations only after
confirming the configured database is the intended development database:

```powershell
npm run db:check
npm run db:migrate
npm run db:seed:dev
npm run dev
```

For a Neon connectivity check from the repository root, run
`npm --prefix server run db:check`. It reads `server/.env`, refuses non-Neon
PostgreSQL URLs, and executes only `SELECT 1`; it does not migrate or modify
database data.

After migrations `008` and `009` are applied, new businesses can register at
`/register`. Configure `STOREFRONT_ROOT_DOMAIN` on the API and
`VITE_STOREFRONT_ROOT_DOMAIN` in the frontend build to use tenant subdomains.
Without wildcard DNS/hosting, use the local store slug selector that is set
during registration, or manually configure and verify a custom domain from the
store setup dashboard. Do not run these migrations against production without
a current backup and explicit approval.

The seed command is optional and is never run by server startup. Run backend
tests with `npm test`; run the frontend checks from the project root. With no
`DATABASE_URL`, the health endpoint returns HTTP 503 with `database.status` set
to `unavailable`. The application does not connect to a database unless a
PostgreSQL URL is configured.

### Phase 8 — Product catalogue API

The API reads published catalogue data from PostgreSQL. At the end of Phase 8, the
React storefront still used its local demo data; Phase 9 connects the customer
catalogue and product details without changing the established design.

Implemented endpoints:

- `GET /api/categories` — active categories with the count of active products.
- `GET /api/products` — active product listing with search, filters, sorting,
  and pagination.
- `GET /api/products/:slug` — active product details with ordered images,
  attributes, available sizes/colours, and each active variant's stock.

Listing query parameters:

- `search`: partial product name or SKU.
- `category`: active category slug.
- `minPrice`, `maxPrice`: PKR bounds against the current price (sale price
  when present, otherwise regular price); up to two decimal places.
- `size`, `color`: match an active, in-stock variant.
- `availability`: `in-stock`, `low-stock`, or `out-of-stock`. Product-level
  low stock follows the existing storefront rule: total stock from 1 through 6.
- `sort`: `newest` (default), `price_asc`, or `price_desc`.
- `page`: positive integer (default `1`); `limit`: integer from `1` to `100`
  (default `12`).

Example responses:

```json
{
  "categories": [
    {
      "id": "1",
      "name": "Development Tops",
      "slug": "development-tops",
      "description": null,
      "productCount": 0
    }
  ]
}
```

```json
{
  "items": [],
  "pagination": { "page": 1, "limit": 12, "total": 0, "totalPages": 0 }
}
```

```json
{
  "product": {
    "id": "4",
    "name": "Example product",
    "slug": "example-product",
    "price": "12900.00",
    "regularPrice": "12900.00",
    "salePrice": null,
    "compareAtPrice": null,
    "currency": "PKR",
    "attributes": { "fabric": "Cotton", "fit": "Relaxed" },
    "images": [],
    "sizes": ["S"],
    "colors": [{ "name": "Oat", "hex": "#d8cbb7" }],
    "variants": [
      {
        "id": "21",
        "sku": "EXAMPLE-OAT-S",
        "size": "S",
        "color": "Oat",
        "stock": 8,
        "availability": "in-stock",
        "available": true
      }
    ]
  }
}
```

Amounts are returned as decimal strings to preserve exact monetary values.
Only active products, active variants, and active categories are exposed.
Listing and detail queries use prepared values; sort choices come from a fixed
allowlist. Validation failures return 400, an unpublished or unknown product
returns a safe 404, and a missing database pool returns a sanitized 503.

Earlier endpoint validation returned the two seeded categories and empty
listing/filter pages because the development sample products are drafts. That
pre-conversion result does not verify connectivity to the current PostgreSQL
backend or to Neon. No live Neon connection is claimed.

### Phase 9 — Frontend catalogue integration

The storefront catalogue uses `GET /api/categories`, `GET /api/products`, and
`GET /api/products/:slug`. Set the public API origin in the root environment
file; this value contains no credentials:

```powershell
Copy-Item .env.example .env
# Set VITE_API_BASE_URL if your backend is not at the default URL.
npm run dev
```

`VITE_API_BASE_URL` defaults to `/api`; Vite proxies local API requests to
`http://127.0.0.1:3000`. This same-origin arrangement is also required for the
HttpOnly admin session cookie. The API service
validates response shapes, reports network and HTTP errors, supports request
cancellation, and supplies an editorial image placeholder when catalogue
images are missing or fail to load. Product search, filters, sorting, and
pagination are sent to the server. Size and colour filters accept exact values
because the current listing API does not include global size/colour facets.

Cart, wishlist, and recently viewed state remain in browser storage. Cart price
and stock values are snapshots; Phase 12 revalidates them before creating
orders. Products
saved in older browser sessions that are no longer published can still appear
as clearly labeled demo entries when they match the existing local demo set.
The homepage's editorial product sections also remain illustrative demo
content; catalogue pages never mix those records into API results.

The database schema has no product-gender field and the category API does not
expose category hierarchy. Men and Women pages therefore use a matching root
category when one exists; otherwise they show an explicit configuration/empty
state rather than guessing product gender from local demo data. In the current
development database the only sample products are drafts, so Shop All returns
an empty live catalogue until products are published through an approved
workflow.

Frontend API service tests run with `node --test test/catalogApi.test.js`.

### Phase 10 — Admin authentication and product management

The admin area is separate from the storefront and starts at `/admin/login`.
Protected pages include `/admin`, `/admin/products`, `/admin/products/new`,
`/admin/products/:id/edit`, `/admin/categories`, and `/admin/inventory`.

The backend exposes these protected routes:

- `POST /api/admin/auth/login`, `POST /api/admin/auth/logout`,
  `GET /api/admin/auth/me`
- `GET /api/admin/dashboard`
- `GET|POST /api/admin/products`, `GET|PATCH /api/admin/products/:id`,
  `PATCH /api/admin/products/:id/status`
- `POST /api/admin/products/:id/images`,
  `POST /api/admin/products/:id/images/upload`,
  `PATCH /api/admin/products/:id/images/order`,
  `DELETE /api/admin/products/:id/images/:imageId`
- `POST /api/admin/products/:id/variants`,
  `PATCH /api/admin/products/:id/variants/:variantId`,
  `PATCH /api/admin/products/:id/variants/:variantId/inventory`
- `GET|POST /api/admin/categories`, `PATCH /api/admin/categories/:id`,
  `GET /api/admin/inventory`

Admin sessions use random opaque tokens in HttpOnly, SameSite=Lax cookies;
only token hashes are persisted in PostgreSQL. State-changing requests require a
CSRF token and an allowed browser origin. Local development uses the Vite
same-origin `/api` proxy; keep the exact local origins in
`server/.env`'s `FRONTEND_ORIGINS` setting. Production cookies are Secure.
Roles are enforced on the API: staff accounts can read; owner/admin accounts
can make changes. Important changes are written to `admin_audit_logs`.

Before starting the API, apply the additive session migration from the
project root:

```powershell
npm --prefix server run db:migrate
```

Create the first owner interactively only when you are ready to do so. This
command prompts for the password without echoing it, hashes it, refuses to run
if an administrator already exists, and creates no default credentials:

```powershell
npm --prefix server run admin:create-first
```

For local development, set `DATABASE_URL` in the ignored `server/.env`. The
frontend only needs the public `VITE_API_BASE_URL=/api` value (the root
`.env.example` already documents it). Never put database credentials in the
frontend environment file.

Product publication uses the existing `draft`, `active`, and `archived`
statuses; products are created as drafts unless an authorized admin selects
otherwise. Image management supports Cloudinary uploads, product-scoped
Cloudinary references, primary selection, and ordering. Phase 12 offers COD only;
wallet transfer instructions and receipt uploads are not implemented.

Run the backend tests with `npm --prefix server test`. No administrator is
created automatically.

### Phase 11 — Cloudinary product image uploads

The admin product editor can upload multiple JPEG, PNG, or WebP images, each
up to 5 MB. Files are previewed in the browser, uploaded one at a time with
progress, and added to the existing product image list. Each product colour
has its own upload action and image gallery; images are assigned to that
colour's database record, with independent ordering and primary-image
selection. Replacing an image uploads its replacement before removing the old
database reference and Cloudinary asset. Only one image is the product-wide default, independent of
the primary image selected for each colour. The API checks the file signature
in addition to the submitted MIME type, uses generated Cloudinary IDs under
`rivelune/products/<product-id>/`, stores image metadata in PostgreSQL, and rejects
arbitrary or cross-product image URLs.

To enable uploads:

1. Create a Cloudinary account and open its API credentials page.
2. Copy the cloud name, API key, and API secret into the ignored
   `server/.env` file using these names:

   ```dotenv
   CLOUDINARY_CLOUD_NAME=your_cloud_name
   CLOUDINARY_API_KEY=your_cloudinary_api_key
   CLOUDINARY_API_SECRET=your_cloudinary_api_secret
   ```

3. Keep these values only in `server/.env`. Do not add them to the root
   `.env`, a `VITE_*` setting, or frontend code. The backend loads this file
   relative to its own source path, independent of the command's working
   directory; explicitly supplied process environment values still take
   precedence.
4. Apply the additive image-metadata migration and restart the API:

   ```powershell
   npm --prefix server run db:migrate
   npm run server:dev
   ```

5. Start the frontend with `npm run dev`, sign in to `/admin/login`, edit a
   product, and use **Product images** to upload files.

If Cloudinary variables are absent, uploads and Cloudinary image references
are unavailable. Removing an image removes its PostgreSQL record and attempts to
delete its Cloudinary asset; if that cleanup fails, the API reports the failure
so an administrator can investigate. Automated tests use mocked provider
responses. A live upload is still required to verify the configured account
and credentials. If the provider reports an authentication failure, verify
that `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and
`CLOUDINARY_API_SECRET` all come from the same Cloudinary account. Do not copy
these values into frontend configuration or share the API secret.
An authenticated store owner can inspect safe runtime diagnostics at
`GET /api/admin/diagnostics/cloudinary`; it reports variable presence, SDK
initialization, process-environment overrides, and the last authentication
error code, but does not make a live Cloudinary request.

The public catalogue continues to return image URLs from `product_images`.
Product cards and galleries retain the existing fallback behavior. Homepage
featured/new-arrival highlights and Complete the Look use live catalogue
products when available; the illustrative homepage preview remains when no
published products are returned or the catalogue API is unavailable.

### Phase 12 — Guest checkout and customer orders

The storefront provides `/checkout`, `/order-confirmation`, and `/track-order`.
Checkout requires no customer account and supports cash on delivery. The server
prices active variants from PostgreSQL, validates stock and coupon eligibility,
calculates shipping from `shipping_rates` or `shipping_settings`, and records
order items, pending payment, initial status history, coupon redemption, and
inventory adjustments in one transaction. Inventory rows are locked and
decremented conditionally to prevent overselling. Hashed idempotency keys
prevent repeated submissions from creating duplicate orders.

Order tracking requires the order number and checkout phone and is
rate-limited. Responses omit customer contact details and the delivery address.
Authorized admins can review recent orders on the dashboard and open the
protected `/admin/orders` list and order details.

The additive `004_guest_checkout` migration adds a country code to orders and
the idempotency-key table. Apply it with `npm --prefix server run db:migrate`.
Shipping uses a matching city/area rate when present, otherwise the
`shipping_settings.default_shipping_fee`. If the singleton settings row is
absent, the existing schema defaults are used (PKR, zero shipping fee, COD
enabled); configure shipping settings before production use.

### Phase 13 — Payments, shipping, and order management

Checkout supports COD and administrator-enabled Easypaisa/JazzCash manual
transfers. Wallet payment details are configured in **Admin → Payment
settings**. Customers transfer the server-calculated order amount, then submit
the transaction reference and a JPEG, PNG, or WebP proof image (maximum 5 MB)
from the confirmation page or order tracking page. Uploading a receipt does
not mark a payment as paid; an authorized administrator must approve or reject
each submission. Never request wallet PINs or OTPs.

Payment proofs are stored as authenticated Cloudinary assets in the dedicated
`rivelune/payment-receipts` folder, separate from public product and company
images. The API retrieves receipt bytes server-side through short-lived signed
downloads; it never sends a Cloudinary URL to the browser. Configure
`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` for
receipt storage. Receipt viewing remains behind the existing authenticated
admin routes.

Use **Admin → Shipping** to configure COD availability, default shipping fee,
free-shipping threshold, shipping zones/rates, and delivery estimates. Checkout
calculates shipping on the server and snapshots configured delivery estimates
on the order. **Admin → Orders** provides search and status/payment filters,
order detail and history, private internal notes, and printing. Wallet payments
must be verified before an order can move to processing or shipment; invalid
status transitions are rejected and cancellations restore reserved inventory.

Apply the additive Phase 13 migration after setting up the database:

```powershell
npm --prefix server run db:migrate
```

The migration `005_payment_order_management` creates the wallet payment
settings, payment decision history, private order notes, and delivery-estimate
snapshot columns. It does not modify earlier migrations. Migration execution
requires a PostgreSQL connection configured by `DATABASE_URL` in `server/.env`.

Before enabling wallet methods, sign in with an authorized admin account and
enter the business account name, account number, and customer instructions in
**Admin → Payment settings**; then enable the method. Verify account details
carefully. Configure shipping zones/rates as needed. For a fresh install,
create the first administrator using the existing secure CLI procedure
(`npm --prefix server run admin:create-first`) after configuring the database.
No default admin account or payment credentials are created automatically.

Manual verification checklist:

1. Apply migration 005, start the API and frontend, and sign in to the admin
   dashboard.
2. Configure a wallet account and shipping settings, then place a test COD
   order and a wallet-transfer order using a published development product.
3. Submit an allowed image proof and confirm it appears only in the protected
   admin payment screen; test rejection and resubmission, then approval.
4. Confirm the customer tracking page shows payment/order state but never
   internal notes or private receipt storage paths.
5. Test shipping-rate selection, order status transition restrictions,
   cancellation stock restoration, and printable order details.

The automated backend suite uses mocks and temporary test directories; it does
not verify connectivity to a production PostgreSQL database or real Easypaisa/
JazzCash accounts. Live payment verification remains a manual business
operation.

### Phase 14 — Theme and visual refinement

The storefront and administrator area share a light/dark theme preference.
The first visit follows the operating-system color preference; choosing a mode
persists it in browser storage across routes and reloads. If storage is blocked,
the chosen theme still applies for the current page session. The theme is set
before the application renders to avoid a flash of the wrong palette. Use the
accessible **Dark**/**Light** control in the storefront header or admin header
(and on admin sign-in).

Dark mode uses charcoal surfaces, adjusted text and accent colors, and
dark-aware form controls/status badges. Both themes retain the existing
editorial photography, image fallbacks, responsive layouts, and visible
keyboard focus styles. Motion is reduced when the operating system requests
reduced motion. Theme preference is local to the current browser and is not
stored in the customer or administrator database.

### Phase 15 — Production quality assurance

The project is prepared for production through environment-specific
configuration. It has not been deployed because no production host, database,
domain, TLS certificate, or Cloudinary account was
provided or approved. Do not use development seed data or test payment details
in production.

#### Installation

```powershell
npm install
npm --prefix server install
cp .env.production.example .env.production
cp server/.env.production.example server/.env.production
npm run build
npm --prefix server run db:migrate
npm --prefix server start
```

For the development server:

```powershell
npm run dev
npm run server:dev
npm --prefix server run db:seed:dev
```

Copying `.env.production` is only an example workflow. Hosting platforms usually
store these values as encrypted environment variables rather than files.
Never commit `.env`, `.env.production`, database passwords, Cloudinary secrets,
private receipt directories, or session credentials.

#### Environment variables

Frontend:

- `VITE_API_BASE_URL`: Public API origin or same-origin `/api`.
- `VITE_STOREFRONT_ROOT_DOMAIN`: Optional domain suffix for tenant subdomains.

Backend:

- `NODE_ENV`: Must be `production` for deployment.
- `HOST` and `PORT`: API listener settings.
- `FRONTEND_ORIGINS`: Comma-separated exact HTTPS storefront origins.
- `STOREFRONT_ROOT_DOMAIN`: Optional root domain used to resolve tenant
  subdomains and allow their HTTPS origins.
- `DEFAULT_COMPANY_SLUG`: Default tenant for the root storefront host.
- `TRUST_PROXY`: Trusted reverse-proxy hops. Use `0` for direct serving; set
  only to the number configured by the reverse proxy.
- `RATE_LIMIT_WINDOW_MS` and `RATE_LIMIT_MAX`: API throttling.
- `DATABASE_URL`: PostgreSQL connection URL. Set the Neon pooled connection
  string as a hosting secret; keep it out of frontend configuration and Git.
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and
  `CLOUDINARY_API_SECRET`: Required for private payment receipts and product
  image uploads.

#### Database setup

Use a dedicated Neon PostgreSQL database and least-privilege application
credentials. Set the pooled `DATABASE_URL` in the hosting environment, then run
migrations only after reviewing the migration plan and confirming the target
database:

```powershell
npm --prefix server run db:migrate
npm --prefix server run admin:create-first
```

The migration runner checks schema migration IDs and checksums, applies
migrations in sorted order, records completed migrations, and rolls back
transactional migrations on failure. Back up the database and verify the
Cloudinary account's retention and recovery settings before migrations or
destructive operations.

The additive tenant migrations preserve existing records by assigning legacy
store data to the existing `rivelune` company. Verify the migration status and
tenant assignments against a database backup before enabling business
registration. For each newly registered store, the owner signs in and completes
branding, contact, currency, shipping, and payment settings under **Store
setup**. Platform administrators manage store status and plan/subscription
metadata under **Company accounts**. A billing provider, automated invoices,
and payment collection are intentionally not implemented.

#### Payment and private receipt setup

Create or verify production Easypaisa/JazzCash account details through the
admin payment-settings screen only after confirming the business account.
Wallet transfers remain pending until an authorized administrator approves a
receipt. Configure the Cloudinary account with least-privilege access and
appropriate retention and recovery settings. RIVELUNE does not return a
Cloudinary delivery URL or storage key to storefront users.

#### Hosting arrangement

##### One-project Vercel deployment

The repository is configured as one Vercel project. Vercel builds the root
Vite application into `dist/`, serves `/` and frontend routes (including
`/admin`) from the SPA, and routes `/api/*` to the catch-all function in
`api/[...path].js`. That function imports the existing Express app without
removing or duplicating the `/api` prefix. The local `server/src/index.js`
entry point and Vite `/api` development proxy remain available.

Vercel runs `npm ci` at the repository root and `npm --prefix server ci` for
the backend. Each package uses its checked-in lockfile. No backend
dependencies are duplicated into the frontend package.

Set these Vercel project environment variables for Production (and Preview
only when using separate test services):

- `NODE_ENV=production`
- `FRONTEND_ORIGINS=https://your-domain.example` (the exact storefront origin)
- `DATABASE_URL` (pooled Neon PostgreSQL connection string)
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `TRUST_PROXY=1` for the Vercel proxy; review this if the proxy topology
  changes.
- `DEFAULT_COMPANY_SLUG` is optional and defaults to `rivelune`.
- `STOREFRONT_ROOT_DOMAIN` is optional for deployments using tenant subdomains.
- `VITE_API_BASE_URL` is optional; the frontend defaults to same-origin `/api`.

The Cloudinary API key and a short-lived signed upload authorization are sent
to the browser only for a payment receipt or admin image upload; the API secret
and signed private receipt-download URLs remain server-side. These uploads go
directly to Cloudinary so they do not exceed Vercel Functions' 4.5 MB
request-body limit. Protected admin receipt downloads are streamed through
Express, never redirected to Cloudinary. Vercel Hobby supports the Functions
and rewrite configuration used here; the Pro/Enterprise-only larger function
body setting is not required. If a browser is abandoned after uploading but
before finalization, an unreferenced Cloudinary asset can remain. Database
failures during finalization trigger cleanup, but interrupted clients require
periodic Cloudinary inventory review and cleanup.

Neon and Cloudinary remain external managed services. Receipts and product
images are not persisted to the Vercel filesystem. Deployments, domains,
environment values, and database migrations must still be configured and
verified separately.

For a non-Vercel deployment, run the static Vite build and the standalone
Express server behind a reverse proxy that sends `/api/*` to Express and
frontend routes to `dist/index.html`. Production cookies require HTTPS.

#### Production verification checklist

Before declaring deployment complete:

1. Verify `/api/health` and database connectivity.
2. Run migrations and verify no development seed data is present.
3. Verify Cloudinary credentials using a test product image, then remove test
   records/assets.
4. Create the first admin through the secure CLI and immediately test login,
   logout, CSRF, and role restrictions.
5. Publish no development products automatically; add or verify real catalogue
   data before opening orders.
6. Place test orders only in an isolated/staging environment. Verify inventory,
   duplicate-submission protection, confirmation, tracking, status history,
   and payment receipt privacy.
7. Confirm HTTPS, authenticated receipt retrieval, Cloudinary recovery settings,
   database restores, and monitoring.

#### Testing commands

```powershell
npm run build
npm run lint
npm --prefix server test
```
