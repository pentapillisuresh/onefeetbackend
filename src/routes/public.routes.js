import { Router } from 'express';

import {
  listCategories
} from '../controllers/category.controller.js';

import {
  publishedImage
} from '../controllers/image-layout.controller.js';

import {
  requireAuth
} from '../middleware/auth.js';

import * as v from '../controllers/venture.controller.js';

import * as p from '../controllers/plot.controller.js';

import * as o from '../controllers/operations.controller.js';

import * as l from '../controllers/layout.controller.js';

import * as m from '../controllers/media.controller.js';

import {
  wrap
} from '../utils/errors.js';


// ==========================================
// CREATE ROUTER
// ==========================================

const r = Router();


// ==========================================
// 1. PUBLIC CATEGORIES
// ==========================================

// Website category dropdown.
// Login is not required.

r.get(
  '/categories',
  wrap(listCategories)
);


// ==========================================
// 2. PUBLIC VENTURES
// ==========================================

// Supports dynamic category filter.

r.get(
  '/ventures',
  wrap(v.publicVentures)
);


// ==========================================
// 3. SINGLE VENTURE
// ==========================================

r.get(
  '/ventures/:id',
  wrap(v.publicVenture)
);


// ==========================================
// 4. VENTURE PLOT POLYGONS
// ==========================================

// Login required for actual plot geometry.

r.get(

  '/ventures/:ventureId/plots/geojson',

  requireAuth,

  wrap(p.plotGeoJSON)

);


// ==========================================
// 5. PUBLISHED CAD LAYOUT
// ==========================================

r.get(

  '/ventures/:ventureId/layout',

  requireAuth,

  wrap(l.publicLayout)

);


// ==========================================
// 6. SINGLE PLOT DETAILS
// ==========================================

r.get(

  '/plots/:id',

  requireAuth,

  wrap(p.publicPlot)

);


// ==========================================
// 7. PUBLIC FILES
// ==========================================

r.get(
  '/files/:id',
  wrap(m.publicDocument)
);


// ==========================================
// 8. CUSTOMER ENQUIRIES
// ==========================================

r.post(
  '/enquiries',
  wrap(o.createEnquiry)
);


// ==========================================
// 9. SITE VISIT REQUESTS
// ==========================================

r.post(
  '/site-visits',
  wrap(o.createVisit)
);


// ==========================================
// 10. PUBLISHED IMAGE LAYOUT
// ==========================================

// Login required for layout images
// displayed over Google Maps.

r.get(

  '/ventures/:ventureId/layout-image',

  requireAuth,

  wrap(publishedImage)

);


// ==========================================
// EXPORT ROUTER
// ==========================================

export default r;