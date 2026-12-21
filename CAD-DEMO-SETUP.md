# 1Feet — local DXF + map + demo OTP release

This release is based on the three project ZIPs supplied by the owner. It preserves the Node.js / Express / MySQL backend, React / Tailwind admin and Next.js / React / Tailwind website. New code is JavaScript/JSX, with Python used only for CAD geometry processing. This is a local development demo, not a survey or production release.

## 1. Back up first
- Stop the three servers and back up your existing source folders and MySQL database.
- Extract the updated ZIPs into separate folders. Do not overwrite your original database, private `.env` files or existing uploads. Copy your existing uploads only if needed. ZIPs deliberately exclude `.env`, node_modules and .next output.
- Use a separate local test database (recommended `onefeet_demo`) if the existing `onefeet` database has any live records. The new DXF importer protects existing inventory: it only imports into an empty venture.

## 2. Backend (PowerShell, inside 1feet-backend)

```powershell
Copy-Item .env.example .env
# Edit .env before running the commands below. Do not overwrite an existing .env without backing it up.
python --version
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r cad-engine\requirements.txt
npm ci
npm run migrate
npm run dev
```

Create the selected database in MySQL Workbench first (e.g. `CREATE DATABASE onefeet_demo CHARACTER SET utf8mb4;`). In `.env` set actual MYSQL_PASSWORD, selected MYSQL_DATABASE, strong ADMIN_PASSWORD (12+ characters), valid ADMIN_EMAIL, and JWT_SECRET (generate via `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`). Existing admin password is not reset by changing `.env`.

Add/retain:
```
NODE_ENV=development
PORT=4000
WEB_ORIGINS=http://localhost:5173,http://localhost:3000
CAD_DEMO_ENABLED=true
DEMO_OTP_ENABLED=true
DEMO_OTP=123456
```

The backend binds to 127.0.0.1 when demo flags are enabled. Check `http://localhost:4000/api/health`. If Python is not on PATH install Python 3.10+; optional `CAD_PYTHON` overrides interpreter path. If pip reports error, verify Python and internet. CAD processing requires ezdxf and Shapely; no AutoCAD purchase is necessary for DXF.

## 3. Admin (PowerShell, inside 1feet-admin-dashboard)
```
Copy-Item .env.example .env
npm ci
npm run dev
```
`.env`:
```
VITE_API_URL=http://localhost:4000/api
VITE_SOCKET_URL=http://localhost:4000
VITE_GOOGLE_MAPS_API_KEY=
VITE_OSM_DEMO_TILES=true
```
Open http://localhost:5173 and log in using the existing Super Admin credentials (not the customer OTP).

## 4. Website (PowerShell, inside 1feet-website)
```
Copy-Item .env.example .env.local
npm ci
npm run dev
```
`.env.local`:
```
NEXT_PUBLIC_API_URL=http://localhost:4000/api
NEXT_PUBLIC_SOCKET_URL=http://localhost:4000
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=
NEXT_PUBLIC_DEMO_OTP=true
NEXT_PUBLIC_OSM_DEMO_TILES=true
NEXT_PUBLIC_SITE_URL=https://1feet.in
```
Open http://localhost:3000. Google and Firebase keys are not needed for the demo. OpenStreetMap standard street-map tiles are optional, internet-dependent, attributed, and meant only for low-volume local testing; `*_OSM_DEMO_TILES=false` gives a fully local coordinate-grid basemap (no network tile requests). See https://operations.osmfoundation.org/policies/tiles/. This is not satellite imagery.

## 5. Create and publish a test venture
1. If no company exists, open website `/list-your-venture`, register a company using an email/password and sign in. The existing company workflow remains password-based. In admin Companies, approve it. If an approved company already exists, skip this.
2. Admin → Ventures → Add venture, select approved company. Example name `DXF Demo - Vizag` and city `Visakhapatnam`. Use illustrative lat 17.6868, lng 83.2185 or another chosen test point; do not assert this is the actual location of the supplied drawing. Keep draft.
3. Admin → CAD Import Studio, choose venture, upload `backend/sample-data/170-2016.dxf` (included) or your copy. Keep layer `PLOTS` for this file. Click Extract real CAD geometry.
4. The engine extracts linework and polygonizes snapped edges. Our actual-file test produced 303 valid candidate polygons from 267 supported linework entities, with 58 candidates containing exactly one numeric text label. These are NOT a verified plot count. Some shapes are not saleable. Other source labels may be absent or ambiguous. The original image reference, dimension graphics and unrelated layers are not converted to inventory.
5. Click a candidate to view its label. Review inclusion, number, approved sq yd, rate and status. Candidates with one matched label are initially selected for convenience but must be reviewed; clear all if desired. Unselected shapes remain visible as linework but are not clickable inventory on the customer map. Unnumbered candidates need a unique plot number. Default status is blocked, price/area blank. Use actual approved values; do not infer legal area or status from the CAD drawing. For a small test, clear all and select two or three confirmed blocks, give them explicit test prices/areas and statuses.
6. Enter demo latitude, longitude, rotation and longest-side size in meters (default 500 m). Save reviewed plots as draft. The backend uniformly scales/rotates and places the drawing near the selected coordinate; these are not surveyed coordinates. It transactionally stores the original file, import job, layout metadata/linework and selected plot polygons in the existing schema. No extra schema migration beyond `npm run migrate` is required. The job ID can be resumed to review the original extraction; unsaved edits are not persisted.
7. Admin → Layout & CAD → select venture → Submit review → Publish layout. Admin → Ventures → open the venture → Submit for review → Review submission → Approved → Publish with layout. Existing company approval and publication rules still apply.
8. Website → refresh → click the venture marker. Guest geometry is not delivered by protected APIs. Log in using any valid-format test Indian mobile number and OTP `123456` (or your configured code). This creates a separate demo customer in MySQL with a demo email, not a verified identity. Then click the layout blocks; selected plot cards show actual saved data. Use Layout/Hide and zoom controls.
9. Admin → Plots & Inventory → choose venture → edit/status; enter reason and confirm as required. Website receives status updates through authenticated Socket.IO; refresh if the connection is interrupted. Admin → Map Studio also shows stored vectors with no Google key.

## 6. Future production integration
Do not deploy demo OTP or illustrative CAD geometry. Disable `DEMO_OTP_ENABLED`, `CAD_DEMO_ENABLED`, `NEXT_PUBLIC_DEMO_OTP`, and both OSM demo tile flags. Use a separate production database. A restricted Google Maps key activates the existing Google renderer, but a key does NOT geographically validate the demonstration coordinates. A surveyed CRS/control-point transformation and reviewed real geometry are still required. The optional Firebase production authentication patch is only reference code; no real SMS delivery has been tested. Do not replace the updated protected public routes with legacy patches.

## 7. Verification and scope
Actual DXF parsed using ezdxf 1.4.4 and Shapely 2.1.2. 303 valid candidate polygons and 58 uniquely labeled candidates verified. Seven Node utility/transform tests passed. Static JavaScript/JSX syntax checks passed. No running MySQL server or browser build was available to verify the end-to-end local integration. The new importer handles supported linework in one selected layer; it does not provide survey-grade alignment, DWG conversion, arbitrary CAD block extraction, or revision reconciliation for existing inventory. Use a new empty demo venture for repeat imports. Retain your existing production backup.
