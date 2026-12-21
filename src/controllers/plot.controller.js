import {
  rows,
  transaction,
} from "../config/db.js";

import {
  Plot,
} from "../models/plot.model.js";

import {
  ventureAccess,
} from "../middleware/auth.js";

import {
  assert,
  validPolygon,
  toJSON,
  finite,
} from "../utils/errors.js";

import {
  audit,
} from "../models/base.model.js";

// ============================================
// 1. LIST VENTURE PLOTS
// ============================================

export async function listPlots(req, res) {

  await ventureAccess(
    req,
    req.params.ventureId
  );

  let data = await Plot.forVenture(
    req.params.ventureId
  );

  if (req.query.status) {

    data = data.filter(
      (p) => p.status === req.query.status
    );
  }

  if (req.query.search) {

    data = data.filter(
      (p) =>
        p.plot_number.includes(
          String(req.query.search)
        )
    );
  }

  res.json({ data });
}

// ============================================
// 2. CREATE INDIVIDUAL PLOT
// ============================================

export async function createPlot(req, res) {

  const v = await ventureAccess(
    req,
    req.params.ventureId,
    true
  );

  const b = req.body;

  assert(
    b.plotNumber,
    400,
    "Plot number required"
  );

  assert(

    !b.status ||

      [
        "available",
        "held",
        "booked",
        "sold",
        "blocked",
      ].includes(b.status),

    400,

    "Invalid status"
  );

  if (
    b.geometry !== undefined &&
    b.geometry !== null
  ) {

    assert(
      validPolygon(b.geometry),
      400,
      "Invalid GeoJSON polygon"
    );
  }

  const out = await rows(
    `
    INSERT INTO plots (
      venture_id,
      layout_version_id,
      plot_number,
      area_sq_yards,
      facing,
      price_per_sq_yard,
      total_price,
      status,
      geometry_geojson,
      label_lat,
      label_lng
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      v.id,

      b.layoutVersionId || null,

      String(b.plotNumber),

      finite(b.areaSqYards),

      b.facing || null,

      finite(b.pricePerSqYard),

      finite(b.totalPrice),

      b.status || "available",

      b.geometry
        ? JSON.stringify(b.geometry)
        : null,

      finite(b.labelLat),

      finite(b.labelLng),
    ]
  );

  await audit(
    req,
    "plot.create",
    "plot",
    out.insertId,
    null,
    b
  );

  res.status(201).json({
    id: out.insertId,
  });
}

// ============================================
// 3. UPDATE PLOT DETAILS
// ============================================

export async function updatePlot(req, res) {

  const [old] = await Plot.find(
    req.params.id
  );

  assert(
    old,
    404,
    "Plot not found"
  );

  await ventureAccess(
    req,
    old.venture_id,
    true
  );

  const b = req.body;

  assert(

    b.geometry === undefined ||

      b.geometry === null ||

      validPolygon(b.geometry),

    400,

    "Invalid GeoJSON polygon"
  );

  const fields = {

    plot_number:
      b.plotNumber ?? old.plot_number,

    area_sq_yards:
      finite(
        b.areaSqYards ?? old.area_sq_yards
      ),

    facing:
      b.facing ?? old.facing,

    price_per_sq_yard:
      finite(
        b.pricePerSqYard ??
          old.price_per_sq_yard
      ),

    total_price:
      finite(
        b.totalPrice ?? old.total_price
      ),

    label_lat:
      finite(
        b.labelLat ?? old.label_lat
      ),

    label_lng:
      finite(
        b.labelLng ?? old.label_lng
      ),
  };

  // Only super admin can change geometry.

  if (b.geometry !== undefined) {

    assert(

      req.user.role === "super_admin",

      403,

      "Only Super Admin may modify geometry"
    );

    assert(

      old.layout_version_id === null,

      409,

      "Versioned geometry must change through a new draft layout"
    );

    fields.geometry_geojson =
      b.geometry
        ? JSON.stringify(b.geometry)
        : null;
  }

  await rows(

    `
    UPDATE plots

    SET ${Object.keys(fields)
      .map((x) => `${x}=?`)
      .join(",")}

    WHERE id = ?
    `,

    [
      ...Object.values(fields),
      old.id
    ]
  );

  await audit(
    req,
    "plot.update",
    "plot",
    old.id,
    old,
    b
  );

  res.json({
    message: "Plot updated",
  });
}

// ============================================
// 4. CHANGE PLOT STATUS
// ============================================

export async function changePlotStatus(req, res) {

  const [plot] = await Plot.find(
    req.params.id
  );

  assert(
    plot,
    404,
    "Plot not found"
  );

  await ventureAccess(
    req,
    plot.venture_id,
    true
  );

  const {
    status,
    reason
  } = req.body;

  assert(

    [
      "available",
      "blocked",
      "held",
      "booked",
      "sold",
    ].includes(status),

    400,

    "Invalid status"
  );

  assert(

    reason &&
      String(reason).trim().length >= 3,

    400,

    "Status change reason required"
  );

  if (status === "sold") {

    assert(

      req.user.role === "super_admin" ||

        req.body.confirmedSale === true,

      400,

      "Sale confirmation required"
    );
  }

  await transaction(async (c) => {

    const [[current]] =
      await c.execute(
        `
        SELECT *
        FROM plots

        WHERE id = ?

        FOR UPDATE
        `,
        [plot.id]
      );

    assert(

      current.status !== "sold" ||

        req.user.role === "super_admin",

      409,

      "Sold plot cannot be changed by company"
    );

    // Prevent releasing a plot with
    // an active held or booked reservation.

    if (

      ["held", "booked"].includes(
        current.status
      ) &&

      status === "available"
    ) {

      const [active] = await c.execute(
        `
        SELECT id

        FROM bookings

        WHERE plot_id = ?

        AND status IN ('held', 'booked')

        LIMIT 1
        `,
        [plot.id]
      );

      assert(

        !active.length,

        409,

        "Active booking must be released first"
      );
    }

    await c.execute(
      `
      UPDATE plots

      SET status = ?

      WHERE id = ?
      `,
      [
        status,
        plot.id
      ]
    );

    await c.execute(
      `
      INSERT INTO audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        before_json,
        after_json,
        ip
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      [
        req.user.id,

        "plot.status",

        "plot",

        plot.id,

        JSON.stringify({
          status: current.status,
        }),

        JSON.stringify({
          status,
          reason,
        }),

        req.ip,
      ]
    );
  });

  // Real-time plot status update.

  req.app
    .get("io")
    ?.to(`venture:${plot.venture_id}`)
    .emit("plot.status.updated", {

      ventureId: plot.venture_id,

      plotId: plot.id,

      status,
    });

  res.json({

    message: "Status updated",

    id: plot.id,

    status,
  });
}

// ============================================
// 5. GET PLOT GEOJSON FOR CUSTOMER MAP
// ============================================

export async function plotGeoJSON(req, res) {

  // Check that venture and company
  // are approved and published.

  const [v] = await rows(
    `
    SELECT

      v.id,

      v.publication_status,

      v.submission_status,

      c.status company_status

    FROM ventures v

    JOIN companies c
      ON c.id = v.company_id

    WHERE v.id = ?
    `,
    [req.params.ventureId]
  );

  assert(

    v &&

      v.publication_status === "published" &&

      v.submission_status === "approved" &&

      v.company_status === "approved",

    404,

    "Venture not found"
  );

  // Get latest published layout.

  const [published] = await rows(
    `
    SELECT
      id,
      alignment_metadata

    FROM layout_versions

    WHERE venture_id = ?

    AND status = 'published'

    ORDER BY version_no DESC

    LIMIT 1
    `,
    [v.id]
  );

  // Get active plots containing geometry.

  const sql =

    `
    SELECT
      id,
      plot_number,
      area_sq_yards,
      facing,
      price_per_sq_yard,
      total_price,
      status,
      geometry_geojson,
      label_lat,
      label_lng

    FROM plots

    WHERE venture_id = ?

    AND is_active = 1

    AND geometry_geojson IS NOT NULL

    AND
    ` +

    (
      published
        ? "layout_version_id = ?"
        : "layout_version_id IS NULL"
    );

  const plots = await rows(

    sql,

    published
      ? [v.id, published.id]
      : [v.id]
  );

  const meta = toJSON(
    published?.alignment_metadata
  );

  // Prevent demo layouts from being
  // exposed outside development mode.

  assert(

    !meta?.demo ||

      (
        process.env.NODE_ENV === "development" &&

        process.env.CAD_DEMO_ENABLED === "true"
      ),

    404,

    "Demo layout unavailable"
  );

  // Return plot geometry, original linework
  // and approved visual map features.

  res.json({

    type: "FeatureCollection",

    demo: Boolean(meta?.demo),

    linework:
      meta?.demo
        ? meta.linework
        : [],

    imageBounds:
      meta?.imageBounds || null,

    // NEW:
    // Approved roads, parks, utility areas,
    // boundary polygons and CAD annotations.

    visuals:
      meta?.visuals || null,

    features: plots

      .filter(
        (p) => toJSON(p.geometry_geojson)
      )

      .map(
        (p) => ({

          type: "Feature",

          id: p.id,

          properties: {

            plotId: p.id,

            plotNumber: p.plot_number,

            areaSqYards: p.area_sq_yards,

            facing: p.facing,

            pricePerSqYard:
              p.price_per_sq_yard,

            price: p.total_price,

            status: p.status,

            labelLat: p.label_lat,

            labelLng: p.label_lng,
          },

          geometry:
            toJSON(p.geometry_geojson),
        })
      ),
  });
}

// ============================================
// 6. GET PUBLIC PLOT DETAILS
// ============================================

export async function publicPlot(req, res) {

  const [p] = await rows(
    `
    SELECT p.*

    FROM plots p

    JOIN ventures v
      ON v.id = p.venture_id

    JOIN companies c
      ON c.id = v.company_id

    WHERE p.id = ?

    AND p.is_active = 1

    AND v.publication_status = 'published'

    AND v.submission_status = 'approved'

    AND c.status = 'approved'
    `,
    [req.params.id]
  );

  assert(
    p,
    404,
    "Plot not found"
  );

  if (p.layout_version_id) {

    const [l] = await rows(
      `
      SELECT
        status,
        alignment_metadata

      FROM layout_versions

      WHERE id = ?
      `,
      [p.layout_version_id]
    );

    assert(

      l?.status === "published",

      404,

      "Plot not published"
    );

    assert(

      !toJSON(l.alignment_metadata)?.demo ||

        (
          process.env.NODE_ENV === "development" &&

          process.env.CAD_DEMO_ENABLED === "true"
        ),

      404,

      "Demo plot unavailable"
    );
  }

  res.json({

    data: {

      ...p,

      geometry_geojson:
        toJSON(p.geometry_geojson),
    },
  });
}

// ============================================
// 7. BULK CREATE PLOTS
// ============================================

export async function bulkCreatePlots(req, res) {

  const v = await ventureAccess(
    req,
    req.params.ventureId,
    true
  );

  const b = req.body;

  const items = b.plots;

  assert(

    Array.isArray(items) &&

      items.length > 0 &&

      items.length <= 1000,

    400,

    "Provide 1–1000 plots"
  );

  // Only a draft layout can receive imported plots.

  if (b.layoutVersionId) {

    const [layout] = await rows(
      `
      SELECT *

      FROM layout_versions

      WHERE id = ?

      AND venture_id = ?
      `,
      [
        b.layoutVersionId,
        v.id
      ]
    );

    assert(

      layout &&
        layout.status === "draft",

      409,

      "Only a draft layout can receive imported plots"
    );
  }

  const seen = new Set();

  // Validate every plot before import.

  for (const p of items) {

    assert(
      p.plotNumber,
      400,
      "Every plot needs a plot number"
    );

    const num = String(p.plotNumber);

    assert(
      !seen.has(num),
      400,
      "Duplicate plot number in import"
    );

    seen.add(num);

    assert(

      p.geometry === null ||

        p.geometry === undefined ||

        validPolygon(p.geometry),

      400,

      "Invalid polygon for " + num
    );

    assert(

      !p.status ||

        [
          "available",
          "held",
          "booked",
          "sold",
          "blocked",
        ].includes(p.status),

      400,

      "Invalid plot status"
    );
  }

  // Insert all plots in one transaction.

  await transaction(async (c) => {

    for (const p of items) {

      await c.execute(
        `
        INSERT INTO plots (
          venture_id,
          layout_version_id,
          plot_number,
          area_sq_yards,
          facing,
          price_per_sq_yard,
          total_price,
          status,
          geometry_geojson,
          label_lat,
          label_lng
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          v.id,

          b.layoutVersionId || null,

          String(p.plotNumber),

          finite(p.areaSqYards),

          p.facing || null,

          finite(p.pricePerSqYard),

          finite(p.totalPrice),

          p.status || "available",

          p.geometry
            ? JSON.stringify(p.geometry)
            : null,

          finite(p.labelLat),

          finite(p.labelLng),
        ]
      );
    }
  });

  await audit(

    req,

    "plots.bulk_import",

    "venture",

    v.id,

    null,

    {
      count: items.length,

      layoutVersionId:
        b.layoutVersionId || null,
    }
  );

  res.status(201).json({

    message: "Plots imported",

    count: items.length,
  });
}