import {
  assert,
  validPolygon,
} from "../utils/errors.js";

// ============================================
// SUPPORTED VISUAL REGION TYPES
// ============================================

const types = new Set([

  "boundary",

  "road",

  "park",

  "utility",

  "other",
]);

// ============================================
// PREPARE APPROVED VISUAL FEATURES
// ============================================

export function prepareVisuals(
  report,
  review,
  transform,
  selectedIds = []
) {

  // Existing CAD imports that do not contain
  // a visual review remain supported.

  if (review === undefined) {
    return undefined;
  }

  // ==========================================
  // VALIDATE REVIEW DATA
  // ==========================================

  assert(

    review &&

      Array.isArray(review.regions) &&

      Array.isArray(review.labels) &&

      review.regions.length <= 2000 &&

      review.labels.length <= 2000,

    400,

    "Invalid visual review"
  );

  // ==========================================
  // MAP ORIGINAL EXTRACTED REGIONS
  // ==========================================

  const regionMap = new Map(

    (report.visualRegions || []).map(

      (r) => [

        r.id,

        r,
      ]
    )
  );

  // ==========================================
  // MAP ORIGINAL EXTRACTED CAD LABELS
  // ==========================================

  const labelMap = new Map(

    (report.visualLabels || []).map(

      (r) => [

        r.id,

        r,
      ]
    )
  );

  // Track duplicate classifications.

  const used = new Set();

  // Protect existing saleable plots.

  const selected = new Set(
    selectedIds.map(Number)
  );

  // ==========================================
  // PREPARE VISUAL REGIONS
  // ==========================================

  const regions = review.regions.map(

    ({ id, kind }) => {

      // Use only geometry from original CAD report.

      const source = regionMap.get(id);

      assert(

        source &&

          types.has(kind) &&

          !used.has(id),

        400,

        "Unknown or duplicate visual region"
      );

      // A saleable plot must never be
      // classified as road, park or utility.

      assert(

        !selected.has(
          Number(source.candidateId)
        ),

        400,

        "A saleable plot cannot also be classified as a visual region"
      );

      used.add(id);

      // Convert original CAD coordinates
      // to geographical coordinates.

      const geometry = {

        type: "Polygon",

        coordinates:
          source.geometry.coordinates.map(

            (r) => r.map(transform)
          ),
      };

      assert(

        validPolygon(geometry),

        400,

        "Invalid visual polygon"
      );

      return {

        id,

        kind,

        geometry,
      };
    }
  );

  // ==========================================
  // PREPARE APPROVED CAD ANNOTATIONS
  // ==========================================

  const labels = review.labels.map(

    (id) => {

      const source = labelMap.get(id);

      assert(

        source &&

          !used.has(id),

        400,

        "Unknown or duplicate visual label"
      );

      used.add(id);

      // Geographical label position.

      const point = transform(
        source.point
      );

      assert(

        point.every(Number.isFinite) &&

          Math.abs(point[0]) <= 180 &&

          Math.abs(point[1]) <= 90,

        400,

        "Invalid visual label position"
      );

      // Retain original source text.

      return {

        id,

        text: source.text,

        kind: source.kind,

        point,
      };
    }
  );

  // ==========================================
  // RETURN APPROVED VISUAL DATA
  // ==========================================

  return {

    regions,

    labels,
  };
}