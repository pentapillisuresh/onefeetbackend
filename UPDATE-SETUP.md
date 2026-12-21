# 1Feet coordinated update — backend
Use this package with the updated Admin and Website ZIPs. Back up the existing MySQL database and preserve your own .env and uploads directory. Do not restore the old schema over existing data.

1. Merge the project files, keeping your local .env. If new, copy .env.example to .env and fill in values.
2. npm ci
3. Confirm MYSQL_DATABASE is your existing database (do not rename it).
4. npm run migrate (adds category default plot and phone_otp_challenges without deleting existing inventory).
5. For existing CAD demo: create a fresh Python venv and pip install -r cad-engine/requirements.txt. Set CAD_PYTHON if needed. CAD demo remains local-only, unchanged survey safety restrictions. For original DXF layers, choose the boundary layer for polygons and optional comma-separated extra layers for context linework; do not choose the title sheet. Already-published layouts use saved geometry; fit changes automatically, but omitted CAD entities are not magically recovered.
6. Configure real OTP (DEMO_OTP_ENABLED=false, website NEXT_PUBLIC_DEMO_OTP=false). Confirm gateway HTTPS, approved 1Feet sender/template (or approved client-provided values) and response format. Enter OTP_API_URL, OTP_API_USER, OTP_API_PASS, OTP_API_SENDER, OTP_SUCCESS_PATTERN (exact vendor success matching regex), OTP_TEXT_TEMPLATE (must include {otp}). The shared example URL used unsecured HTTP; this code intentionally refuses unencrypted requests. Do not include gateway credentials in the browser or logs. Rotate credentials shared in chat. No actual OTP is sent by tests.
7. npm run dev

Endpoints added:
- POST /api/auth/phone/send {phone}, POST /api/auth/phone/verify {phone,otp}. Six random digits, 5 minutes, 60 sec resend, max 5 sends/hour/phone and five verification attempts, server-side digest, one-time consumption. Verified-phone customer identities are separate from previous demo/customer email or staff accounts.
- GET /api/public/ventures?category=plot|flat|individual. Existing rows default plot.
- POST /api/manage/ventures/:id/image-layout multipart file,north,south,east,west creates private image draft. Submit/publish via existing layouts workflow. Requires verified north-up rectangular image bounds. No automated polygon detection from photos; optional vector inventory requires separate review. Published image bytes served at authenticated GET /api/public/ventures/:id/layout-image; geojson response returns imageBounds. Public project photos (not private layouts) may appear in cards.
- Public venture list/detail include photo_id for the latest public photo. Existing company/venture approval gates remain.

Production: use HTTPS for API and website, restrict Google keys, secure MySQL TLS, disable demo OTP and CAD demo. The existing CAD demo is NOT a surveyed or production placement workflow. The image workflow accepts verified bounds; verify alignment before publication. No real provider call, MySQL instance, or live Google map tested here. Unit tests: npm test. Backend package deliberately omits .env, database contents, uploaded customer files, sample CAD files, node_modules and Windows .venv.
