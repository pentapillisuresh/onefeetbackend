# Updated local CAD demo

**Start with [CAD-DEMO-SETUP.md](CAD-DEMO-SETUP.md)** for the current setup, real DXF import, no-key map, and fixed OTP. Older instructions below are retained as background. Do not overwrite the new backend routes with legacy patches.

# LandOS — MySQL MVC API (JavaScript / Express)

Backend only, no React frontend and no TypeScript. MySQL 8+, Node 20+.

## Install and run

1. Create a blank MySQL database: `CREATE DATABASE landos CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
2. `cp .env.example .env` and configure MySQL, JWT and the fixed Super Admin credentials. **Do not use example secrets.**
3. `npm install`
4. `npm run migrate`
5. `npm run dev`
6. `GET http://localhost:4000/api/health` should return `{"ok":true,...}`.

### Fixed Super Admin login

Configured by `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`. On the first start, an account is inserted **only if no super_admin exists**; subsequent environment changes do not reset its password. For resets, use a controlled database/admin maintenance operation. Do not ship the `.env` file.

`POST /api/auth/login` with JSON `{"email":"admin@example.com","password":"YOUR_PASSWORD"}`. Response includes a bearer token. Send `Authorization: Bearer <token>` to `/api/manage/*`.

### Company / venture relationship

`POST /api/auth/register/company`: `{ "companyName":"ABC Developers", "name":"Director", "email":"director@example.com", "password":"strong_password_123", "phone":"9000000000" }`.

Creates one **pending** company and its `company_admin` account. Super Admin reviews via `PATCH /api/manage/companies/:id/review` body `{ "status":"approved", "notes":"Checked documents" }`.

One company can own **unlimited ventures**, each venture can contain any number of plots; management permissions are company-scoped.

### Example: create and publish a venture

- `POST /api/manage/ventures` body `{ "name":"Green Valley", "state":"Telangana", "city":"Chegunta", "latitude":17.4, "longitude":78.5, "startingPrice":17500 }` (company admin or super admin with `companyId`).
- `POST /api/manage/ventures/:id/submit`.
- `PATCH /api/manage/ventures/:id/review` body `{ "status":"approved" }` (super admin).
- `POST /api/manage/ventures/:id/publish` (super admin). To require a published mapped layout, send `{ "requireLayout":true }`.
- `GET /api/public/ventures` returns only approved, published ventures from approved companies.

### Plots and availability

- `POST /api/manage/ventures/:id/plots` with `plotNumber`, `areaSqYards`, `pricePerSqYard`, `totalPrice`, `geometry` (optional GeoJSON Polygon), `layoutVersionId` (optional).
- `PATCH /api/manage/plots/:id/status` body `{ "status":"sold", "reason":"Verified sale", "confirmedSale":true }`.
- `GET /api/public/ventures/:id/plots/geojson` returns clickable GeoJSON geometry and statuses.
- Socket.IO: client sends `venture.join` with published venture ID; receives `plot.status.updated` events.

### CAD / Google Maps integration seam

This backend **does not require a Google Maps API key** to store ventures and plots. The future React frontend uses Google's *browser* API key to render satellite imagery. Store public Google Maps credentials in frontend configuration and restrict by referrer/API.

Upload real `DWG/DXF` via `POST /api/manage/documents` multipart form fields: `file`, `kind=cad`, `ventureId`. The API stores the file and creates an import job with status `uploaded`. It **does not pretend to decode CAD automatically**; connect a DXF parsing/georeferencing worker to convert source geometry to valid longitude/latitude GeoJSON and associate plots with a draft layout version. The mapping editor must validate alignment and approved plans. Existing JSON geometry can already be saved through the plot/layout APIs.

Uploads use local disk in this development backend; production should use signed URLs/object storage, malware scanning, MIME/content inspection, proper retention rules and secured download paths. Current middleware checks extensions and file sizes, not full file content.

### Public and customer workflows

- `POST /api/auth/register/customer` for customer login.
- `POST /api/public/enquiries`, `POST /api/public/site-visits` for forms. Anonymous submissions are supported; captcha/rate limiting should be hardened before exposure.
- `POST /api/customer/favourites`, `GET /api/customer/favourites`.
- `POST /api/customer/holds` makes a **15-minute temporary hold** with transaction-level plot lock; server periodically expires holds.
- `GET /api/manage/enquiries`, `PATCH /api/manage/enquiries/:id`.
- `GET /api/manage/bookings`, `PATCH /api/manage/bookings/:id` (actions `confirm`, `cancel`, `sold`).
- `GET /api/manage/dashboard`, `GET /api/manage/reports` return true database aggregates with 0/null when empty.

### Security / deployment limitations

This is a substantial **development backend**, not audited production software. Before launch: add email/phone verification, password reset, access revocation strategies, refresh sessions, anti-bot controls, stricter input schemas/field caps, transactional ownership checks, security scanning, automated integration tests, per-company staff provisioning, a real CAD worker, payment reconciliation, richer review lifecycle, reliable notification queues and full data privacy processes. Use HTTPS and database backups. No Google API or CAD file was supplied; neither integration is claimed as operational.
