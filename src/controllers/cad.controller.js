import path from "node:path";
import { unlink } from "node:fs/promises";

import {
  rows,
  transaction,
} from "../config/db.js";

import {
  assert,
  toJSON,
  validPolygon,
} from "../utils/errors.js";

import {
  ventureAccess,
} from "../middleware/auth.js";

import {
  extractCad,
  demoTransform,
} from "../services/cad.service.js";

import {
  prepareVisuals,
} from "../services/cad-visual.service.js";

// ============================================
// DEMO CONFIGURATION
// ============================================

function dev() {
  assert(
    process.env.NODE_ENV === "development" &&
      process.env.CAD_DEMO_ENABLED === "true",
    403,
    "Demo CAD import is disabled"
  );
}

const ALLOWED_STATUSES = [
  "available",
  "blocked",
  "sold",
  "booked",
];

// ============================================
// HELPER FUNCTIONS
// ============================================

function normalizeNumber(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function validNumericValue(value) {
  return (
    value !== null &&
    value !== undefined &&
    String(value).trim() !== "" &&
    Number.isFinite(Number(value))
  );
}

// Exact coordinate comparison for the same
// original CAD extraction and transformation.

function geometryKey(value) {
  const geometry =
    typeof value === "string"
      ? JSON.parse(value)
      : value;

  if (
    !geometry ||
    geometry.type !== "Polygon"
  ) {
    return null;
  }

  return JSON.stringify(
    geometry.coordinates
  );
}

function validatePlacement({
  latitude,
  longitude,
  rotation,
  span,
}) {
  assert(
    [
      latitude,
      longitude,
      rotation,
      span,
    ].every(validNumericValue),
    400,
    "Invalid demo placement values"
  );

  const lat = Number(latitude);
  const lng = Number(longitude);
  const rot = Number(rotation);
  const size = Number(span);

  assert(
    Math.abs(lat) < 80 &&
      Math.abs(lng) < 179 &&
      Math.abs(rot) <= 360 &&
      size >= 20 &&
      size <= 5000,
    400,
    "Invalid demo placement"
  );

  return {
    lat,
    lng,
    rot,
    size,
  };
}

// ============================================
// 1. UPLOAD AND EXTRACT CAD
// ============================================

export async function preview(req, res) {
  let stored = false;

  try {
    dev();

    const venture = await ventureAccess(
      req,
      req.params.ventureId,
      true
    );

    assert(
      req.file &&
        path
          .extname(req.file.originalname)
          .toLowerCase() === ".dxf",
      400,
      "Upload a DXF file"
    );

    const layer = String(
      req.body.layer || "PLOTS"
    ).trim();

    const result = await extractCad(
      req.file.path,
      layer,
      String(req.body.extraLayers || "").slice(0, 1000)
    );

    assert(
      Array.isArray(result.candidates) &&
        result.candidates.length > 0 &&
        result.candidates.length <= 1000,
      400,
      "No usable candidates or too many candidates"
    );

    const jobId = await transaction(
      async (connection) => {

        // Lock venture during import creation.

        await connection.execute(
          `
          SELECT id
          FROM ventures
          WHERE id = ?
          FOR UPDATE
          `,
          [venture.id]
        );

        // Save original CAD document.

        const [document] =
          await connection.execute(
            `
            INSERT INTO documents (
              company_id,
              venture_id,
              kind,
              original_name,
              storage_name,
              mime_type,
              size_bytes,
              visibility,
              uploaded_by
            )
            VALUES (
              ?, ?, 'cad', ?, ?, ?, ?,
              'private', ?
            )
            `,
            [
              venture.company_id,
              venture.id,
              req.file.originalname,
              req.file.filename,
              req.file.mimetype,
              req.file.size,
              req.user.id,
            ]
          );

        // Store complete CAD extraction.

        const [job] =
          await connection.execute(
            `
            INSERT INTO cad_import_jobs (
              venture_id,
              document_id,
              status,
              report_json,
              created_by
            )
            VALUES (
              ?, ?, 'needs_review', ?, ?
            )
            `,
            [
              venture.id,
              document.insertId,
              JSON.stringify(result),
              req.user.id,
            ]
          );

        // Do not change a ready layout
        // back to needs_review.

        await connection.execute(
          `
          UPDATE ventures
          SET layout_status = 'needs_review'
          WHERE id = ?
          AND layout_status <> 'ready'
          `,
          [venture.id]
        );

        return job.insertId;
      }
    );

    stored = true;

    return res.json({
      ...result,
      jobId,
      ventureId: venture.id,
    });

  } catch (error) {

    if (req.file && !stored) {
      await unlink(req.file.path).catch(
        () => {}
      );
    }

    throw error;
  }
}

// ============================================
// 2. RESUME EXISTING CAD IMPORT
// ============================================

export async function getPreview(req, res) {
  dev();

  const [job] = await rows(
    `
    SELECT *
    FROM cad_import_jobs
    WHERE id = ?
    `,
    [req.params.jobId]
  );

  assert(
    job,
    404,
    "Import not found"
  );

  await ventureAccess(
    req,
    job.venture_id,
    true
  );

  assert(
    job.report_json,
    409,
    "No parsed CAD report"
  );

  const report = toJSON(job.report_json);

  // ==========================================
  // GET EXISTING LAYOUT
  // ==========================================

  const [layout] = job.layout_version_id
    ? await rows(
        `
        SELECT alignment_metadata
        FROM layout_versions
        WHERE id = ?
        AND venture_id = ?
        `,
        [
          job.layout_version_id,
          job.venture_id,
        ]
      )
    : [];

  const metadata = toJSON(
    layout?.alignment_metadata
  );

  const inventoryByCandidate = {};

  // ==========================================
  // LOAD EXISTING PLOT INVENTORY
  // ==========================================

  if (job.status === "completed") {
    assert(
      metadata?.demo === true,
      409,
      "Original CAD placement is missing"
    );

    const placement = validatePlacement(
      metadata
    );

    const transform = demoTransform(
      report.bounds,
      placement.lat,
      placement.lng,
      placement.rot,
      placement.size
    );

    // Get real plot information from MySQL.

    const savedPlots = await rows(
      `
      SELECT
        id,
        plot_number,
        status,
        area_sq_yards,
        price_per_sq_yard,
        geometry_geojson
      FROM plots
      WHERE venture_id = ?
        AND layout_version_id = ?
        AND is_active = 1
      `,
      [
        job.venture_id,
        job.layout_version_id,
      ]
    );

    // ==========================================
    // MATCH ORIGINAL CAD GEOMETRY
    // ==========================================

    const byGeometry = new Map(
      savedPlots
        .filter((p) => p.geometry_geojson)
        .map((p) => [
          geometryKey(p.geometry_geojson),
          p,
        ])
    );

    // Match each original CAD candidate
    // with the actual saved plot.

    for (
      const candidate of report.candidates || []
    ) {
      const key = geometryKey({
        type: "Polygon",

        coordinates:
          candidate.geometry.coordinates.map(
            (ring) => ring.map(transform)
          ),
      });

      const plot = byGeometry.get(key);

      if (plot) {
        inventoryByCandidate[candidate.id] = {
          id: plot.id,

          number: plot.plot_number,

          status: plot.status,

          area: plot.area_sq_yards,

          rate: plot.price_per_sq_yard,
        };
      }
    }

    // Prevent incorrect status mapping
    // if the original geometry was changed.

    assert(
      Object.keys(inventoryByCandidate).length ===
        savedPlots.filter(
          (p) => p.geometry_geojson
        ).length,

      409,

      "Saved inventory geometry does not match this CAD job; use Plot inventory to manage statuses"
    );
  }

  // ==========================================
  // RETURN CAD REPORT WITH LIVE INVENTORY
  // ==========================================

  return res.json({
    ...report,

    visualReview:
      metadata?.visualReview ||
      report.visualReview,

    jobId: job.id,

    ventureId: job.venture_id,

    jobStatus: job.status,

    layoutId: job.layout_version_id,

    inventoryByCandidate,
  });
}

// ============================================
// 3. PREPARE REVIEWED PLOTS
// ============================================

function preparePlots(
  plots,
  report,
  transform
) {
  const seenNumbers = new Set();
  const seenIds = new Set();
  const seenGeometry = new Set();

  const candidates = new Map(
    report.candidates.map((candidate) => [
      Number(candidate.id),
      candidate,
    ])
  );

  return plots.map((plot) => {

    assert(
      plot && typeof plot === "object",
      400,
      "Invalid plot data"
    );

    const candidate = candidates.get(
      Number(plot.id)
    );

    const number = String(
      plot.number ?? ""
    ).trim();

    const normalized =
      normalizeNumber(number);

    assert(
      candidate,
      400,
      `Invalid candidate ID: ${plot.id}`
    );

    assert(
      number.length > 0 &&
        number.length <= 70,
      400,
      "Missing or invalid plot number"
    );

    assert(
      !seenNumbers.has(normalized),
      400,
      `Duplicate plot number: ${number}`
    );

    assert(
      !seenIds.has(candidate.id),
      400,
      `Duplicate candidate: ${candidate.id}`
    );

    seenNumbers.add(normalized);
    seenIds.add(candidate.id);

    assert(
      ALLOWED_STATUSES.includes(plot.status),
      400,
      `Invalid status for plot ${number}`
    );

    const area =
      plot.area === "" ||
      plot.area == null
        ? null
        : Number(plot.area);

    const rate =
      plot.rate === "" ||
      plot.rate == null
        ? null
        : Number(plot.rate);

    assert(
      area === null ||
        (
          Number.isFinite(area) &&
          area > 0 &&
          area <= 1e10
        ),
      400,
      `Invalid area for plot ${number}`
    );

    assert(
      rate === null ||
        (
          Number.isFinite(rate) &&
          rate >= 0 &&
          rate <= 1e12
        ),
      400,
      `Invalid price for plot ${number}`
    );

    const totalPrice =
      area === null || rate === null
        ? null
        : area * rate;

    assert(
      totalPrice === null ||
        totalPrice < 1e15,
      400,
      `Invalid total price for plot ${number}`
    );

    // Convert local CAD coordinates into
    // geographic polygon coordinates.

    const geometry = {
      type: "Polygon",

      coordinates:
        candidate.geometry.coordinates.map(
          (ring) => ring.map(transform)
        ),
    };

    assert(
      validPolygon(geometry),
      400,
      `Invalid geometry for plot ${number}`
    );

    const key = geometryKey(geometry);

    assert(
      !seenGeometry.has(key),
      400,
      `Duplicate geometry for plot ${number}`
    );

    seenGeometry.add(key);

    const point = transform(
      candidate.point
    );

    assert(
      Array.isArray(point) &&
        point.length >= 2 &&
        Number.isFinite(point[0]) &&
        Number.isFinite(point[1]),
      400,
      `Invalid label position for ${number}`
    );

    return {
      candidateId: candidate.id,
      number,
      normalized,
      area,
      rate,
      totalPrice,
      status: plot.status,
      geometry,
      geometryKey: key,
      point,
    };
  });
}

// ============================================
// 4. INSERT A NEW PLOT
// ============================================

async function insertPlot(
  connection,
  ventureId,
  layoutId,
  plot
) {
  await connection.execute(
    `
    INSERT INTO plots (
      venture_id,
      layout_version_id,
      plot_number,
      area_sq_yards,
      price_per_sq_yard,
      total_price,
      status,
      geometry_geojson,
      label_lat,
      label_lng
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      ventureId,
      layoutId,
      plot.number,
      plot.area,
      plot.rate,
      plot.totalPrice,
      plot.status,
      JSON.stringify(plot.geometry),
      plot.point[1],
      plot.point[0],
    ]
  );
}

// ============================================
// 5. CREATE OR MERGE CAD LAYOUT
// ============================================

export async function commit(req, res) {
  dev();

  const venture = await ventureAccess(
    req,
    req.params.ventureId,
    true
  );

  const {
    jobId,
    plots,
    latitude,
    longitude,
    rotation = 0,
    span = 500,
    mergePublished = false,
    visualReview,
  } = req.body;

  assert(
    Number.isInteger(Number(jobId)) &&
      Number(jobId) > 0,
    400,
    "Invalid CAD import job"
  );

  assert(
    Array.isArray(plots) &&
      plots.length > 0 &&
      plots.length <= 1000,
    400,
    "Select at least one reviewed plot"
  );

  const placement = validatePlacement({
    latitude,
    longitude,
    rotation,
    span,
  });

  const result = await transaction(
    async (connection) => {

      // =====================================
      // LOCK VENTURE
      // =====================================

      const [[lockedVenture]] =
        await connection.execute(
          `
          SELECT *
          FROM ventures
          WHERE id = ?
          FOR UPDATE
          `,
          [venture.id]
        );

      assert(
        lockedVenture,
        404,
        "Venture not found"
      );

      // =====================================
      // GET IMPORT JOB
      // =====================================

      const [[job]] =
        await connection.execute(
          `
          SELECT *
          FROM cad_import_jobs
          WHERE id = ?
          AND venture_id = ?
          FOR UPDATE
          `,
          [
            jobId,
            venture.id,
          ]
        );

      assert(
        job && job.report_json,
        404,
        "CAD import not found"
      );

      assert(
        [
          "needs_review",
          "completed",
        ].includes(job.status),
        409,
        "CAD import is not ready"
      );

      const report = toJSON(
        job.report_json
      );

      assert(
        report &&
          Array.isArray(report.candidates) &&
          Array.isArray(report.bounds) &&
          Array.isArray(report.lines),
        400,
        "Invalid CAD extraction report"
      );

      // =====================================
      // GET EXISTING PLOTS
      // =====================================

      const [existingPlots] =
        await connection.execute(
          `
          SELECT
            id,
            plot_number,
            layout_version_id,
            geometry_geojson,
            status,
            area_sq_yards,
            price_per_sq_yard

          FROM plots

          WHERE venture_id = ?

          FOR UPDATE
          `,
          [venture.id]
        );

      const isMerge =
        existingPlots.length > 0;

      let layoutId;
      let transform;
      let metadata;

      // =====================================
      // EXISTING LAYOUT MERGE
      // =====================================

      if (isMerge) {

        assert(
          mergePublished === true,
          409,
          "Enable merge to add plots to existing inventory"
        );

        // Only merge the original completed CAD job.
        // New extractions could contain overlapping
        // or altered boundaries.

        assert(
          job.status === "completed" &&
            job.layout_version_id,
          409,
          "Resume the original completed CAD import job before merging"
        );

        layoutId = job.layout_version_id;

        // Every existing plot must belong
        // to the original layout.

        assert(
          existingPlots.every(
            (plot) =>
              String(
                plot.layout_version_id
              ) === String(layoutId)
          ),
          409,
          "Existing plots belong to different layouts. Manual revision required."
        );

        const [[layout]] =
          await connection.execute(
            `
            SELECT *
            FROM layout_versions

            WHERE id = ?
            AND venture_id = ?

            FOR UPDATE
            `,
            [
              layoutId,
              venture.id,
            ]
          );

        assert(
          layout,
          404,
          "Existing layout not found"
        );

        assert(
          String(layout.source_file_id) ===
            String(job.document_id),
          409,
          "CAD source does not match original layout"
        );

        metadata = toJSON(
          layout.alignment_metadata
        );

        assert(
          metadata &&
            metadata.demo === true,
          409,
          "Only demonstration layouts support direct merging"
        );

        // Reuse original placement.
        // Never move existing plots when merging.

        const originalPlacement =
          validatePlacement({
            latitude: metadata.latitude,
            longitude: metadata.longitude,
            rotation: metadata.rotation,
            span: metadata.span,
          });

        transform = demoTransform(
          report.bounds,
          originalPlacement.lat,
          originalPlacement.lng,
          originalPlacement.rot,
          originalPlacement.size
        );
      }

      // =====================================
      // FIRST TIME CAD IMPORT
      // =====================================

      else {

        assert(
          job.status === "needs_review",
          409,
          "Create a new CAD import for an empty venture"
        );

        transform = demoTransform(
          report.bounds,
          placement.lat,
          placement.lng,
          placement.rot,
          placement.size
        );

        metadata = {

          demo: true,

          warning:
            "Illustrative placement, not surveyed",

          latitude: placement.lat,
          longitude: placement.lng,
          rotation: placement.rot,
          span: placement.size,

          linework: report.lines.map(
            (line) => line.map(transform)
          ),
        };
      }

      // =====================================
      // PREPARE ALL SELECTED PLOTS
      // =====================================

      const prepared = preparePlots(
        plots,
        report,
        transform
      );

      // =====================================
      // PREPARE VISUAL DESIGN
      // =====================================

      // Style only: never mutate saleable inventory.

      if (!isMerge) {

        const visuals = prepareVisuals(
          report,
          visualReview,
          transform,

          prepared.map(
            (p) => p.candidateId
          )
        );

        if (visuals) {
          metadata.visuals = visuals;
          metadata.visualReview = visualReview;
        }
      }

      // =====================================
      // EXISTING INVENTORY VALIDATION
      // =====================================

      const existingByNumber = new Map();

      const existingByGeometry = new Map();

      if (isMerge) {

        // Verify existing polygons still correspond
        // to original extracted CAD candidates.

        const originalGeometry = new Set(

          report.candidates.map(

            (candidate) =>
              geometryKey({

                type: "Polygon",

                coordinates:
                  candidate.geometry.coordinates.map(
                    (ring) => ring.map(transform)
                  ),
              })
          )
        );

        for (const plot of existingPlots) {

          const number = normalizeNumber(
            plot.plot_number
          );

          const key = geometryKey(
            plot.geometry_geojson
          );

          assert(
            key &&
              originalGeometry.has(key),
            409,
            `Existing plot ${plot.plot_number} has changed geometry. Manual revision required.`
          );

          assert(
            !existingByNumber.has(number) &&
              !existingByGeometry.has(key),
            409,
            "Duplicate existing inventory detected"
          );

          existingByNumber.set(
            number,
            plot
          );

          existingByGeometry.set(
            key,
            plot
          );
        }
      }

      const newPlots = [];
      const skippedPlots = [];

      // =====================================
      // FIND NEW AND EXISTING BLOCKS
      // =====================================

      for (const plot of prepared) {

        const byNumber =
          existingByNumber.get(
            plot.normalized
          );

        const byGeometry =
          existingByGeometry.get(
            plot.geometryKey
          );

        // Same number, different polygon:
        // reject to avoid incorrect plots.

        if (byNumber && !byGeometry) {

          assert(
            false,
            409,
            `Plot ${plot.number} already exists with different geometry`
          );
        }

        // Same polygon, different number:
        // reject accidental renumbering.

        if (byGeometry && !byNumber) {

          assert(
            false,
            409,
            `This block already belongs to plot ${byGeometry.plot_number}. Keep its existing number.`
          );
        }

        // Existing plot: preserve all
        // database information.

        if (byNumber && byGeometry) {

          assert(
            String(byNumber.id) ===
              String(byGeometry.id),
            409,
            `Conflicting plot ${plot.number}`
          );

          skippedPlots.push({
            id: byNumber.id,
            number: byNumber.plot_number,
          });

          continue;
        }

        // New reviewed plot.

        newPlots.push(plot);
      }

      assert(
        existingPlots.length +
          newPlots.length <= 1000,
        400,
        "Maximum plot inventory exceeded"
      );

      // =====================================
      // CREATE LAYOUT IF FIRST IMPORT
      // =====================================

      if (!isMerge) {

        const [[counter]] =
          await connection.execute(
            `
            SELECT
              COALESCE(
                MAX(version_no),
                0
              ) + 1 AS n

            FROM layout_versions

            WHERE venture_id = ?
            `,
            [venture.id]
          );

        const [layout] =
          await connection.execute(
            `
            INSERT INTO layout_versions (
              venture_id,
              version_no,
              source_file_id,
              alignment_metadata,
              notes,
              created_by
            )
            VALUES (?, ?, ?, ?, ?, ?)
            `,
            [
              venture.id,
              counter.n,
              job.document_id,
              JSON.stringify(metadata),
              "Demo CAD placement; not surveyed",
              req.user.id,
            ]
          );

        layoutId = layout.insertId;
      }

      // =====================================
      // INSERT ONLY NEW PLOTS
      // =====================================

      for (const plot of newPlots) {

        await insertPlot(
          connection,
          venture.id,
          layoutId,
          plot
        );
      }

      // =====================================
      // UPDATE CAD JOB
      // =====================================

      await connection.execute(
        `
        UPDATE cad_import_jobs

        SET
          status = 'completed',
          layout_version_id = ?

        WHERE id = ?
        `,
        [
          layoutId,
          job.id,
        ]
      );

      // =====================================
      // UPDATE LOCATION FOR FIRST IMPORT
      // =====================================

      if (!isMerge) {

        await connection.execute(
          `
          UPDATE ventures

          SET
            latitude = ?,
            longitude = ?

          WHERE id = ?
          `,
          [
            placement.lat,
            placement.lng,
            venture.id,
          ]
        );
      }

      // =====================================
      // AUDIT LOG
      // =====================================

      const summary = {

        layoutId,

        jobId: job.id,

        mode: isMerge
          ? "merge"
          : "create",

        added: newPlots.length,

        skipped: skippedPlots.length,

        total:
          existingPlots.length +
          newPlots.length,

        demo: true,
      };

      await connection.execute(
        `
        INSERT INTO audit_logs (
          actor_id,
          action,
          entity_type,
          entity_id,
          after_json,
          ip
        )
        VALUES (?, ?, ?, ?, ?, ?)
        `,
        [
          req.user.id,

          isMerge
            ? "cad.demo.merge"
            : "cad.demo.import",

          "venture",

          venture.id,

          JSON.stringify(summary),

          req.ip,
        ]
      );

      // =====================================
      // RESPONSE
      // =====================================

      return {

        success: true,

        message: isMerge
          ? "Existing CAD layout merged successfully"
          : "CAD layout imported successfully",

        layoutId,

        mode: isMerge
          ? "merge"
          : "create",

        count: newPlots.length,

        added: newPlots.length,

        skipped: skippedPlots.length,

        skippedPlots,

        total:
          existingPlots.length +
          newPlots.length,

        placement: {
          latitude: metadata.latitude,
          longitude: metadata.longitude,
          rotation: metadata.rotation,
          span: metadata.span,
        },
      };
    }
  );

  return res
    .status(
      result.mode === "merge"
        ? 200
        : 201
    )
    .json(result);
}

// ============================================
// 6. SAVE VISUAL DESIGN ONLY
// ============================================

// Update only decorative geometry on
// the original saved CAD layout.
//
// Existing plot rows, statuses, prices,
// coordinates and publication state
// remain untouched.

export async function saveVisuals(req, res) {

  dev();

  const venture = await ventureAccess(
    req,
    req.params.ventureId,
    true
  );

  const {
    jobId,
    visualReview
  } = req.body;

  assert(
    visualReview,
    400,
    "Visual review required"
  );

  const result = await transaction(
    async (c) => {

      // Lock existing venture.

      await c.execute(
        `
        SELECT id
        FROM ventures
        WHERE id = ?
        FOR UPDATE
        `,
        [venture.id]
      );

      // Find the original completed CAD job.

      const [[job]] = await c.execute(
        `
        SELECT *
        FROM cad_import_jobs

        WHERE id = ?
        AND venture_id = ?
        AND status = 'completed'

        FOR UPDATE
        `,
        [
          jobId,
          venture.id
        ]
      );

      assert(
        job?.layout_version_id,
        409,
        "Resume the original completed CAD job"
      );

      // Lock original layout.

      const [[layout]] = await c.execute(
        `
        SELECT *
        FROM layout_versions

        WHERE id = ?
        AND venture_id = ?

        FOR UPDATE
        `,
        [
          job.layout_version_id,
          venture.id
        ]
      );

      const meta = toJSON(
        layout?.alignment_metadata
      );

      const report = toJSON(
        job.report_json
      );

      assert(

        meta?.demo === true &&

          String(layout.source_file_id) ===
            String(job.document_id) &&

          report?.visualRegions,

        409,

        "Repair/reprocess original CAD context first"
      );

      // Preserve geographical placement.

      const placement =
        validatePlacement(meta);

      const transform = demoTransform(
        report.bounds,
        placement.lat,
        placement.lng,
        placement.rot,
        placement.size
      );

      // Get existing saleable inventory.

      const [plots] = await c.execute(
        `
        SELECT geometry_geojson

        FROM plots

        WHERE layout_version_id = ?
        AND venture_id = ?
        `,
        [
          layout.id,
          venture.id
        ]
      );

      const inventory = new Set(
        plots.map(
          (p) => geometryKey(p.geometry_geojson)
        )
      );

      // Identify CAD candidates already used
      // by existing plot inventory.

      const selectedIds = report.candidates

        .filter(
          (p) =>
            inventory.has(

              geometryKey({

                type: "Polygon",

                coordinates:
                  p.geometry.coordinates.map(
                    (r) => r.map(transform)
                  ),
              })
            )
        )

        .map(
          (p) => p.id
        );

      // Prepare approved visual regions.

      const visuals = prepareVisuals(
        report,
        visualReview,
        transform,
        selectedIds
      );

      // Update visual metadata only.

      await c.execute(
        `
        UPDATE layout_versions

        SET alignment_metadata = ?

        WHERE id = ?
        `,
        [
          JSON.stringify({
            ...meta,
            visuals,
            visualReview
          }),

          layout.id
        ]
      );

      // Save audit log.

      await c.execute(
        `
        INSERT INTO audit_logs (
          actor_id,
          action,
          entity_type,
          entity_id,
          after_json,
          ip
        )
        VALUES (?, ?, ?, ?, ?, ?)
        `,
        [
          req.user.id,

          "cad.visuals.update",

          "layout",

          layout.id,

          JSON.stringify({
            regions: visuals.regions.length,
            labels: visuals.labels.length,
          }),

          req.ip
        ]
      );

      return {
        layoutId: layout.id,

        regions: visuals.regions.length,

        labels: visuals.labels.length,
      };
    }
  );

  res.json(result);
}