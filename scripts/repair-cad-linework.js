// Local maintenance utility: restore missing display linework only.
// Usage: node scripts/repair-cad-linework.js --venture 1 [--layout 1] [--layers 0] [--apply]

import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

import {
  pool,
  rows,
  transaction
} from '../src/config/db.js';

import {
  extractCad,
  demoTransform
} from '../src/services/cad.service.js';

// ============================================
// COMMAND LINE ARGUMENTS
// ============================================

const args = process.argv.slice(2);

const value = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
};

const venture = value('--venture', '');
const layout = value('--layout', '');
const layers = value('--layers', '0');
const apply = args.includes('--apply');

// ============================================
// HELPER FUNCTIONS
// ============================================

const need = (condition, message) => {
  if (!condition) {
    throw new Error(message);
  }
};

const parse = (v) =>
  typeof v === 'string' ? JSON.parse(v) : v;

const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical(v[k])])
        )
      : v;

const hash = (v) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(v)))
    .digest('hex');

const validLine = (l) =>
  Array.isArray(l) &&
  l.length >= 2 &&
  l.every(
    (p) =>
      Array.isArray(p) &&
      p.length >= 2 &&
      p.slice(0, 2).every(Number.isFinite)
  );

// ============================================
// MAIN REPAIR FUNCTION
// ============================================

async function main() {

  // ==========================================
  // 1. VALIDATE ENVIRONMENT
  // ==========================================

  need(
    process.env.NODE_ENV === 'development' &&
      process.env.CAD_DEMO_ENABLED === 'true',
    'This maintenance script is restricted to local CAD demonstration mode.'
  );

  need(
    ['localhost', '127.0.0.1'].includes(
      process.env.MYSQL_HOST || '127.0.0.1'
    ),
    'This script requires a local MySQL database.'
  );

  need(
    /^\d+$/.test(venture) &&
      (!layout || /^\d+$/.test(layout)),
    'Provide --venture ID and optionally --layout ID'
  );

  // ==========================================
  // 2. FIND EXISTING PUBLISHED CAD LAYOUT
  // ==========================================

  const sql = `
    SELECT
      l.id layout_id,
      l.venture_id,
      l.status,
      l.alignment_metadata,
      l.source_file_id,
      j.id job_id,
      j.report_json,
      d.storage_name,
      d.original_name

    FROM layout_versions l

    JOIN cad_import_jobs j
      ON j.layout_version_id = l.id
      AND j.venture_id = l.venture_id
      AND j.document_id = l.source_file_id
      AND j.status = 'completed'

    JOIN documents d
      ON d.id = l.source_file_id
      AND d.venture_id = l.venture_id
      AND d.kind = 'cad'

    WHERE l.venture_id = ?
      AND l.status = 'published'

      ${layout ? ' AND l.id = ?' : ''}
  `;

  const matches = await rows(
    sql,
    layout ? [venture, layout] : [venture]
  );

  need(
    matches.length === 1,
    'Expected exactly one published CAD layout and completed original import job; check the venture/layout ID.'
  );

  const original = matches[0];

  const report = parse(original.report_json);

  const meta = parse(original.alignment_metadata);

  // ==========================================
  // 3. VALIDATE EXISTING CAD DATA
  // ==========================================

  need(
    meta?.demo === true &&
      !meta.imageBounds,
    'Only original CAD demo layouts are supported.'
  );

  need(
    Array.isArray(report?.bounds) &&
      report.bounds.length === 4 &&
      report.bounds.every(Number.isFinite),
    'Original CAD bounds are unavailable.'
  );

  need(
    Array.isArray(report.lines) &&
      report.lines.length &&
      report.lines.every(validLine) &&
      Array.isArray(meta.linework),
    'Original linework is missing or invalid.'
  );

  need(
    meta.linework.length === report.lines.length,
    'Saved layout and CAD job linework differ; stop for manual review.'
  );

  // ==========================================
  // 4. ORIGINAL GEOGRAPHICAL PLACEMENT
  // ==========================================

  const lat = Number(meta.latitude);
  const lng = Number(meta.longitude);
  const rotation = Number(meta.rotation);
  const span = Number(meta.span);

  need(
    [lat, lng, rotation, span].every(Number.isFinite) &&
      span > 0,
    'Original map-placement metadata is invalid.'
  );

  const transform = demoTransform(
    report.bounds,
    lat,
    lng,
    rotation,
    span
  );

  // Verify saved geographic geometry agrees
  // with original report and transform.

  const close = (a, b) =>
    Math.abs(a - b) <= 1e-8;

  need(
    report.lines.every(
      (line, i) =>
        Array.isArray(meta.linework[i]) &&
        meta.linework[i].length === line.length &&

        line.every((p, k) => {
          const q = transform(p);
          const old = meta.linework[i][k];

          return (
            Array.isArray(old) &&
            close(q[0], old[0]) &&
            close(q[1], old[1])
          );
        })
    ),
    'Original transform does not reproduce saved linework. No change made.'
  );

  // ==========================================
  // 5. LOCATE ORIGINAL DXF FILE
  // ==========================================

  need(
    original.storage_name ===
      path.basename(original.storage_name) &&

      /\.dxf$/i.test(original.storage_name),

    'Invalid original source filename.'
  );

  const source = path.resolve(
    process.env.UPLOAD_DIR || './uploads',
    original.storage_name
  );

  await fs.access(source);

  // ==========================================
  // 6. RE-EXTRACT CAD GEOMETRY
  // ==========================================

  const refreshed = await extractCad(
    source,
    report.plotLayer || 'PLOTS',
    layers
  );

  need(
    refreshed.bounds?.length === 4 &&

      report.bounds.every(
        (v, i) =>
          Math.abs(v - refreshed.bounds[i]) <= 0.01
      ),

    'Re-extracted PLOTS bounds differ from the original. No change made.'
  );

  need(
    Array.isArray(refreshed.contextLines) &&
      refreshed.contextLines.every(validLine),

    'New context is invalid.'
  );

  // ==========================================
  // 7. IDENTIFY MISSING LINEWORK
  // ==========================================

  const key = (line) =>
    JSON.stringify(line);

  const seen = new Set(
    report.lines.map(key)
  );

  const additional = [];

  for (const line of refreshed.contextLines) {

    // Avoid duplicate lines and reversed duplicates.

    if (
      seen.has(key(line)) ||
      seen.has(key([...line].reverse()))
    ) {
      continue;
    }

    seen.add(key(line));
    additional.push(line);
  }

  const newLines = [
    ...report.lines,
    ...additional
  ];

  // ==========================================
  // 8. CALCULATE COMPLETE DISPLAY BOUNDS
  // ==========================================

  const bounds = [
    Infinity,
    Infinity,
    -Infinity,
    -Infinity
  ];

  for (const l of newLines) {
    for (const [x, y] of l) {

      bounds[0] = Math.min(bounds[0], x);

      bounds[1] = Math.min(bounds[1], y);

      bounds[2] = Math.max(bounds[2], x);

      bounds[3] = Math.max(bounds[3], y);
    }
  }

  // ==========================================
  // 9. EXTRACT VISUAL REGIONS
  // ==========================================

  // Preserve original candidate IDs.
  // The extractor must reproduce them exactly
  // before visual review.

  const visualRegions = [

    ...report.candidates

      .filter(
        (p) =>
          !p.number &&
          !p.labels?.length
      )

      .map((p) => ({
        id: 'candidate-' + p.id,

        geometry: p.geometry,

        point: p.point,

        suggested: 'none',

        source: 'Unnumbered plot-layer block',

        candidateId: p.id
      })),

    ...refreshed.visualRegions.filter(
      (p) => !p.candidateId
    )
  ];

  // ==========================================
  // 10. PROTECT EXISTING VISUAL REVIEW
  // ==========================================

  // Preserve region IDs on reruns
  // when a review already exists.

  need(

    !meta.visualReview ||

      (
        hash(report.visualRegions) ===
          hash(visualRegions) &&

        hash(report.visualLabels) ===
          hash(refreshed.visualLabels)
      ),

    'Existing visual review differs from extraction; stop for manual review.'
  );

  // ==========================================
  // 11. PREPARE UPDATED CAD REPORT
  // ==========================================

  const newReport = {

    ...report,

    visualRegions,

    visualLabels: refreshed.visualLabels,

    lines: newLines,

    displayBounds: bounds,

    contextLayers: refreshed.contextLayers,

    contextLines: [
      ...(report.contextLines || []),
      ...additional
    ]
  };

  // Preserve original geographical alignment.

  const newMeta = {

    ...meta,

    linework: [
      ...meta.linework,

      ...additional.map(
        (l) => l.map(transform)
      )
    ]
  };

  // ==========================================
  // 12. DISPLAY REPAIR SUMMARY
  // ==========================================

  console.log({

    ventureId: original.venture_id,

    layoutId: original.layout_id,

    jobId: original.job_id,

    source: original.original_name,

    previousLines: report.lines.length,

    newContextLines: additional.length,

    totalLines: newLines.length,

    existingCandidates: report.candidates?.length,

    mode: apply ? 'apply' : 'dry-run'
  });

  // ==========================================
  // 13. DRY RUN MODE
  // ==========================================

  if (!apply) {

    console.log(
      'Dry run only. No database changes. Add --apply after verifying the target.'
    );

    return;
  }

  // Stop when there is nothing new to save.

  if (
    !additional.length &&
    hash(newReport) === hash(report)
  ) {

    console.log(
      'No new visual context. No database changes.'
    );

    return;
  }

  // ==========================================
  // 14. DATABASE TRANSACTION
  // ==========================================

  await transaction(async (c) => {

    // Lock the original rows and confirm
    // the snapshot has not changed.

    const [[locked]] = await c.execute(

      `
        SELECT
          status,
          source_file_id,
          alignment_metadata

        FROM layout_versions

        WHERE id = ?
          AND venture_id = ?

        FOR UPDATE
      `,

      [
        original.layout_id,
        venture
      ]
    );

    const [[job]] = await c.execute(

      `
        SELECT
          status,
          document_id,
          layout_version_id,
          report_json

        FROM cad_import_jobs

        WHERE id = ?
          AND venture_id = ?

        FOR UPDATE
      `,

      [
        original.job_id,
        venture
      ]
    );

    // ========================================
    // 15. VALIDATE LOCKED DATABASE DATA
    // ========================================

    need(

      locked?.status === 'published' &&

      job?.status === 'completed' &&

      String(locked.source_file_id) ===
        String(original.source_file_id) &&

      String(job.document_id) ===
        String(original.source_file_id) &&

      String(job.layout_version_id) ===
        String(original.layout_id) &&

      hash(parse(locked.alignment_metadata)) ===
        hash(meta) &&

      hash(parse(job.report_json)) ===
        hash(report),

      'Layout/import changed during repair. No database changes.'
    );

    // ========================================
    // 16. CREATE ORIGINAL LAYOUT BACKUP
    // ========================================

    const dir = path.resolve(
      'cad-repair-backups'
    );

    await fs.mkdir(dir, {
      recursive: true
    });

    const backup = path.join(

      dir,

      `venture-${venture}-layout-${original.layout_id}-${Date.now()}.json`
    );

    await fs.writeFile(

      backup,

      JSON.stringify(
        {
          layoutId: original.layout_id,

          jobId: original.job_id,

          alignmentMetadata: meta,

          report
        },
        null,
        2
      ),

      {
        flag: 'wx',
        mode: 0o600
      }
    );

    // ========================================
    // 17. UPDATE LAYOUT METADATA ONLY
    // ========================================

    await c.execute(

      `
        UPDATE layout_versions

        SET alignment_metadata = ?

        WHERE id = ?
      `,

      [
        JSON.stringify(newMeta),

        original.layout_id
      ]
    );

    // ========================================
    // 18. UPDATE CAD IMPORT REPORT ONLY
    // ========================================

    await c.execute(

      `
        UPDATE cad_import_jobs

        SET report_json = ?

        WHERE id = ?
      `,

      [
        JSON.stringify(newReport),

        original.job_id
      ]
    );

    console.log(
      'Original linework backup:',
      backup
    );
  });

  // ==========================================
  // 19. SUCCESS MESSAGE
  // ==========================================

  console.log(
    'Linework repaired. Existing plots, numbers, statuses and location are unchanged.'
  );
}

// ============================================
// EXECUTE SCRIPT
// ============================================

try {

  await main();

} catch (e) {

  console.error(
    'Repair stopped:',
    e.message
  );

  process.exitCode = 1;

} finally {

  await pool.end();

}