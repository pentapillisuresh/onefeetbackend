import { requireCategory } from './category.controller.js';

import { rows } from '../config/db.js';

import { Venture } from '../models/venture.model.js';

import {
  assert,
  slugify,
  toJSON,
  pageParams,
  finite
} from '../utils/errors.js';

import {
  ventureAccess
} from '../middleware/auth.js';

import {
  audit
} from '../models/base.model.js';


// ==========================================
// PREPARE VENTURE VALUES
// ==========================================

const vals = (b, old = {}) => ({

  category:
    b.category ??
    old.category ??
    'plot',

  name:
    b.name ??
    old.name,

  description:
    b.description ??
    old.description ??
    null,

  state:
    b.state ??
    old.state ??
    null,

  district:
    b.district ??
    old.district ??
    null,

  city:
    b.city ??
    old.city ??
    null,

  locality:
    b.locality ??
    old.locality ??
    null,

  address:
    b.address ??
    old.address ??
    null,

  latitude:
    finite(
      b.latitude ??
      old.latitude
    ),

  longitude:
    finite(
      b.longitude ??
      old.longitude
    ),

  area_acres:
    finite(
      b.areaAcres ??
      old.area_acres
    ),

  approval_type:
    b.approvalType ??
    old.approval_type ??
    null,

  approval_number:
    b.approvalNumber ??
    old.approval_number ??
    null,

  rera_number:
    b.reraNumber ??
    old.rera_number ??
    null,

  starting_price:
    finite(
      b.startingPrice ??
      old.starting_price
    ),

  amenities:
    b.amenities ??
    toJSON(old.amenities) ??
    []

});


// ==========================================
// DATABASE COLUMNS
// ==========================================

const columns = [

  'category',
  'name',
  'description',
  'state',
  'district',
  'city',
  'locality',
  'address',
  'latitude',
  'longitude',
  'area_acres',
  'approval_type',
  'approval_number',
  'rera_number',
  'starting_price',
  'amenities'

];


// ==========================================
// VALIDATE VENTURE
// ==========================================

async function check(v) {

  // Check dynamic category from MySQL.

  await requireCategory(v.category);

  assert(
    v.name &&
    String(v.name).trim().length >= 2,
    400,
    'Venture name required'
  );

  assert(
    v.latitude === null ||
    (
      v.latitude >= -90 &&
      v.latitude <= 90
    ),
    400,
    'Invalid latitude'
  );

  assert(
    v.longitude === null ||
    (
      v.longitude >= -180 &&
      v.longitude <= 180
    ),
    400,
    'Invalid longitude'
  );

  assert(
    Array.isArray(v.amenities),
    400,
    'Amenities must be an array'
  );

}


// ==========================================
// CREATE VENTURE
// ==========================================

export async function createVenture(req, res) {

  const companyId =
    req.user.role === 'super_admin'
      ? req.body.companyId
      : req.user.company_id;

  assert(
    companyId,
    400,
    'Company required'
  );


  const [company] = await rows(
    `
    SELECT status
    FROM companies
    WHERE id = ?
    `,
    [companyId]
  );


  assert(
    company,
    404,
    'Company not found'
  );


  if (req.user.role !== 'super_admin') {

    assert(
      company.status === 'approved',
      403,
      'Company pending approval'
    );

  }


  const v = vals(req.body);

  await check(v);


  const slug =
    slugify(v.name) +
    '-' +
    Date.now().toString(36);


  const args = columns.map(
    k =>
      k === 'amenities'
        ? JSON.stringify(v[k])
        : v[k]
  );


  const out = await rows(
    `
    INSERT INTO ventures (
      company_id,
      slug,
      created_by,
      ${columns.join(',')}
    )

    VALUES (
      ?,
      ?,
      ?,
      ${columns.map(() => '?').join(',')}
    )
    `,
    [
      companyId,
      slug,
      req.user.id,
      ...args
    ]
  );


  await audit(
    req,
    'venture.create',
    'venture',
    out.insertId,
    null,
    v
  );


  res.status(201).json({
    id: out.insertId,
    slug
  });

}


// ==========================================
// GET ADMIN VENTURES
// ==========================================

export async function listVentures(req, res) {

  const {
    page,
    limit,
    offset
  } = pageParams(req.query);


  const conditions = [];

  const args = [];


  // Company access restrictions.

  if (req.user.role !== 'super_admin') {

    conditions.push('v.company_id = ?');

    args.push(req.user.company_id);

  }


  // Dynamic category filter.

  if (req.query.category) {

    await requireCategory(req.query.category);

    conditions.push('v.category = ?');

    args.push(req.query.category);

  }


  const scope = conditions.length
    ? ' WHERE ' + conditions.join(' AND ')
    : '';


  const totalResult = await rows(
    `
    SELECT COUNT(*) n

    FROM ventures v

    ${scope}
    `,
    args
  );


  const total = totalResult[0].n;


  const data = await rows(
    `
    SELECT

      v.*,

      pc.name AS category_name,

      pc.kind AS category_kind,

      c.name AS company_name,

      (
        SELECT COUNT(*)

        FROM plots p

        WHERE p.venture_id = v.id

        AND p.is_active = 1

      ) AS total_plots,

      (
        SELECT COUNT(*)

        FROM plots p

        WHERE p.venture_id = v.id

        AND p.status = 'available'

        AND p.is_active = 1

      ) AS available_plots


    FROM ventures v

    JOIN companies c
      ON c.id = v.company_id

    LEFT JOIN property_categories pc
      ON pc.code = v.category


    ${scope}

    ORDER BY v.created_at DESC

    LIMIT ? OFFSET ?
    `,
    [
      ...args,
      limit,
      offset
    ]
  );


  res.json({
    data,
    total,
    page,
    limit
  });

}


// ==========================================
// GET SINGLE VENTURE
// ==========================================

export async function getVenture(req, res) {

  await ventureAccess(
    req,
    req.params.id
  );


  const [data] = await Venture.find(
    req.params.id
  );


  res.json({
    data
  });

}


// ==========================================
// UPDATE VENTURE
// ==========================================

export async function updateVenture(req, res) {

  const old = await ventureAccess(
    req,
    req.params.id,
    true
  );


  assert(
    old.publication_status !== 'archived',
    409,
    'Archived venture'
  );


  const v = vals(
    req.body,
    old
  );


  await check(v);


  await rows(
    `
    UPDATE ventures

    SET ${columns.map(
      k => `${k} = ?`
    ).join(',')}

    WHERE id = ?
    `,
    [
      ...columns.map(
        k =>
          k === 'amenities'
            ? JSON.stringify(v[k])
            : v[k]
      ),

      old.id
    ]
  );


  await audit(
    req,
    'venture.update',
    'venture',
    old.id,
    old,
    v
  );


  res.json({
    message: 'Venture updated'
  });

}


// ==========================================
// SUBMIT VENTURE FOR REVIEW
// ==========================================

export async function submitVenture(req, res) {

  const v = await ventureAccess(
    req,
    req.params.id,
    true
  );


  assert(
    [
      'draft',
      'needs_changes',
      'rejected'
    ].includes(v.submission_status),
    409,
    'Venture already submitted or approved'
  );


  assert(
    v.latitude !== null &&
    v.longitude !== null,
    400,
    'Venture location required before submitting'
  );


  await rows(
    `
    UPDATE ventures

    SET
      submission_status = 'submitted',
      review_notes = NULL

    WHERE id = ?
    `,
    [v.id]
  );


  await audit(
    req,
    'venture.submit',
    'venture',
    v.id,
    null,
    {
      status: 'submitted'
    }
  );


  res.json({
    message: 'Submitted for review'
  });

}


// ==========================================
// REVIEW VENTURE
// ==========================================

export async function reviewVenture(req, res) {

  const [v] = await Venture.find(
    req.params.id
  );


  assert(
    v,
    404,
    'Venture not found'
  );


  const {
    status,
    notes
  } = req.body;


  assert(
    [
      'approved',
      'rejected',
      'needs_changes'
    ].includes(status),
    400,
    'Invalid review status'
  );


  assert(
    [
      'submitted',
      'needs_changes',
      'approved',
      'rejected'
    ].includes(v.submission_status),

    409,
    'Venture must be submitted'
  );


  await rows(
    `
    UPDATE ventures

    SET
      submission_status = ?,
      review_notes = ?,
      reviewed_by = ?

    WHERE id = ?
    `,
    [
      status,
      notes || null,
      req.user.id,
      v.id
    ]
  );


  await audit(
    req,
    'venture.review',
    'venture',
    v.id,
    {
      status: v.submission_status
    },
    {
      status,
      notes
    }
  );


  res.json({
    message: 'Venture reviewed'
  });

}


// ==========================================
// PUBLISH VENTURE
// ==========================================

export async function publishVenture(req, res) {

  const [v] = await Venture.find(
    req.params.id
  );


  assert(
    v,
    404,
    'Venture not found'
  );


  assert(
    v.submission_status === 'approved',
    409,
    'Venture review pending'
  );


  // Prevent demo layouts in production.

  const [demoLayout] = await rows(
    `
    SELECT id

    FROM layout_versions

    WHERE venture_id = ?

    AND JSON_EXTRACT(
      alignment_metadata,
      '$.demo'
    ) = true

    LIMIT 1
    `,
    [v.id]
  );


  assert(
    !demoLayout ||
    (
      process.env.NODE_ENV === 'development' &&
      process.env.CAD_DEMO_ENABLED === 'true'
    ),
    403,
    'Demo venture cannot be published in production'
  );


  const [c] = await rows(
    `
    SELECT status

    FROM companies

    WHERE id = ?
    `,
    [v.company_id]
  );


  assert(
    c.status === 'approved',
    409,
    'Company not approved'
  );


  assert(
    v.latitude !== null &&
    v.longitude !== null,
    400,
    'Missing map location'
  );


  if (req.body.requireLayout === true) {

    const [l] = await rows(
      `
      SELECT id

      FROM layout_versions

      WHERE venture_id = ?

      AND status = 'published'

      LIMIT 1
      `,
      [v.id]
    );


    assert(
      l,
      409,
      'Published layout required'
    );

  }


  await rows(
    `
    UPDATE ventures

    SET
      publication_status = 'published',
      published_at = NOW()

    WHERE id = ?
    `,
    [v.id]
  );


  await audit(
    req,
    'venture.publish',
    'venture',
    v.id,
    null,
    {
      published: true
    }
  );


  res.json({
    message: 'Published'
  });

}


// ==========================================
// ARCHIVE VENTURE
// ==========================================

export async function archiveVenture(req, res) {

  const [v] = await Venture.find(
    req.params.id
  );


  assert(
    v,
    404,
    'Venture not found'
  );


  await rows(
    `
    UPDATE ventures

    SET publication_status = 'archived'

    WHERE id = ?
    `,
    [v.id]
  );


  await audit(
    req,
    'venture.archive',
    'venture',
    v.id,
    null,
    {
      archived: true
    }
  );


  res.json({
    message: 'Archived'
  });

}


// ==========================================
// PUBLIC WEBSITE VENTURES
// ==========================================

export async function publicVentures(req, res) {

  let data = await Venture.publicList();


  // Search by venture or area.

  const q = String(
    req.query.search || ''
  ).trim().toLowerCase();


  if (q) {

    data = data.filter(
      v => [

        v.name,
        v.city,
        v.district,
        v.locality,
        v.state,
        v.developer_name

      ].some(
        s => s?.toLowerCase().includes(q)
      )
    );

  }


  // Dynamic category filter.

  if (req.query.category) {

    await requireCategory(
      req.query.category
    );


    data = data.filter(
      v =>
        v.category ===
        req.query.category
    );

  }


  // State filter.

  if (req.query.state) {

    data = data.filter(
      v =>
        v.state?.toLowerCase() ===
        String(
          req.query.state
        ).toLowerCase()
    );

  }


  // Available plot filter.

  if (req.query.available === 'true') {

    data = data.filter(
      v => v.available_plots > 0
    );

  }


  // Price filter.

  const min = finite(
    req.query.minPrice
  );

  const max = finite(
    req.query.maxPrice
  );


  if (min !== null) {

    data = data.filter(
      v => v.starting_price >= min
    );

  }


  if (max !== null) {

    data = data.filter(
      v => v.starting_price <= max
    );

  }


  // Google Maps bounds filter.

  if (req.query.bounds) {

    const b = String(
      req.query.bounds
    ).split(',').map(Number);


    assert(
      b.length === 4 &&
      b.every(Number.isFinite),
      400,
      'bounds must be south,west,north,east'
    );


    data = data.filter(
      v =>

        v.latitude >= b[0] &&

        v.latitude <= b[2] &&

        v.longitude >= b[1] &&

        v.longitude <= b[3]
    );

  }


  res.json({
    data
  });

}


// ==========================================
// PUBLIC SINGLE VENTURE
// ==========================================

export async function publicVenture(req, res) {

  const [v] = await rows(
    `
    SELECT

      v.*,

      pc.name AS category_name,

      pc.kind AS category_kind,

      c.name AS developer_name,

      (
        SELECT d.id

        FROM documents d

        WHERE d.venture_id = v.id

        AND d.kind = 'photo'

        AND d.visibility = 'public'

        ORDER BY d.id DESC

        LIMIT 1

      ) AS photo_id


    FROM ventures v

    JOIN companies c
      ON c.id = v.company_id

    LEFT JOIN property_categories pc
      ON pc.code = v.category


    WHERE (
      v.id = ?
      OR v.slug = ?
    )

    AND v.publication_status = 'published'

    AND v.submission_status = 'approved'

    AND c.status = 'approved'
    `,
    [
      req.params.id,
      req.params.id
    ]
  );


  assert(
    v,
    404,
    'Venture not found'
  );


  // Hide demo layouts outside local development.

  if (
    !(
      process.env.NODE_ENV === 'development' &&
      process.env.CAD_DEMO_ENABLED === 'true'
    )
  ) {

    const [demo] = await rows(
      `
      SELECT id

      FROM layout_versions

      WHERE venture_id = ?

      AND JSON_EXTRACT(
        alignment_metadata,
        '$.demo'
      ) = true

      LIMIT 1
      `,
      [v.id]
    );


    assert(
      !demo,
      404,
      'Venture not found'
    );

  }


  // Existing plot availability counts.

  const counts = await rows(
    `
    SELECT

      status,

      COUNT(*) AS count

    FROM plots

    WHERE venture_id = ?

    AND is_active = 1

    GROUP BY status
    `,
    [v.id]
  );


  res.json({

    data: {
      ...v,
      amenities: toJSON(v.amenities)
    },

    availability: counts

  });

}