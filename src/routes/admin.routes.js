import { Router } from 'express';

import * as categories from '../controllers/category.controller.js';

import * as v from '../controllers/venture.controller.js';

import * as p from '../controllers/plot.controller.js';

import * as c from '../controllers/company.controller.js';

import * as o from '../controllers/operations.controller.js';

import * as m from '../controllers/media.controller.js';

import * as l from '../controllers/layout.controller.js';

import * as d from '../controllers/dashboard.controller.js';

import * as cad from '../controllers/cad.controller.js';

import {
  createImageLayout
} from '../controllers/image-layout.controller.js';

import {
  requireAuth,
  permit
} from '../middleware/auth.js';

import {
  upload
} from '../middleware/upload.js';

import {
  wrap
} from '../utils/errors.js';


// ==========================================
// CREATE ADMIN ROUTER
// ==========================================

const r = Router();


// ==========================================
// AUTHENTICATION
// ==========================================

r.use(

  requireAuth,

  permit(
    'super_admin',
    'company_admin',
    'company_staff'
  )

);


// ==========================================
// 1. DASHBOARD
// ==========================================

r.get(
  '/dashboard',
  wrap(d.dashboard)
);


r.get(
  '/reports',
  wrap(d.reports)
);


// ==========================================
// 2. NOTIFICATIONS
// ==========================================

r.get(
  '/notifications',
  wrap(d.notifications)
);


r.patch(
  '/notifications/:id/read',
  wrap(d.readNotification)
);


// ==========================================
// 3. COMPANY PROFILE
// ==========================================

r.get(
  '/companies/me',
  wrap(c.myCompany)
);


r.patch(
  '/companies/me',
  permit('company_admin'),
  wrap(c.updateCompany)
);


// ==========================================
// 4. COMPANY MANAGEMENT
// ==========================================

// Get all registered companies.
// Only Super Admin.

r.get(
  '/companies',
  permit('super_admin'),
  wrap(c.listCompanies)
);


// NEW: CREATE COMPANY FROM ADMIN DASHBOARD
//
// Super Admin can directly register a company.
//
// Supports:
// - Company details
// - Company email and mobile
// - Registration number
// - Website and address
// - Pending or approved status
// - Optional company administrator account
// - Secure password hashing
// - Audit logs

r.post(

  '/companies',

  permit('super_admin'),

  wrap(c.createCompany)

);


// Get individual company details.
// Includes company ventures.

r.get(
  '/companies/:id',
  permit('super_admin'),
  wrap(c.getCompany)
);


// Review company.
//
// Supported statuses:
// - pending
// - approved
// - rejected
// - suspended

r.patch(
  '/companies/:id/review',
  permit('super_admin'),
  wrap(c.reviewCompany)
);


// ==========================================
// 5. CATEGORY MANAGEMENT
// ==========================================

// Get categories.

r.get(
  '/categories',
  wrap(categories.listCategories)
);


// Create category.
// Only Super Admin.

r.post(
  '/categories',
  permit('super_admin'),
  wrap(categories.createCategory)
);


// Rename category.
// Only Super Admin.

r.patch(
  '/categories/:code',
  permit('super_admin'),
  wrap(categories.updateCategory)
);


// ==========================================
// 6. VENTURE MANAGEMENT
// ==========================================

r.get(
  '/ventures',
  wrap(v.listVentures)
);


r.get(
  '/ventures/:id',
  wrap(v.getVenture)
);


r.post(

  '/ventures',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(v.createVenture)

);


r.patch(

  '/ventures/:id',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(v.updateVenture)

);


// Submit venture.

r.post(

  '/ventures/:id/submit',

  permit(
    'company_admin',
    'super_admin'
  ),

  wrap(v.submitVenture)

);


// Review venture.

r.patch(
  '/ventures/:id/review',
  permit('super_admin'),
  wrap(v.reviewVenture)
);


// Publish venture.

r.post(
  '/ventures/:id/publish',
  permit('super_admin'),
  wrap(v.publishVenture)
);


// Archive venture.

r.post(
  '/ventures/:id/archive',
  permit('super_admin'),
  wrap(v.archiveVenture)
);


// ==========================================
// 7. PLOT MANAGEMENT
// ==========================================

r.get(
  '/ventures/:ventureId/plots',
  wrap(p.listPlots)
);


// Bulk plot import.

r.post(

  '/ventures/:ventureId/plots/bulk',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(p.bulkCreatePlots)

);


// Create plot.

r.post(

  '/ventures/:ventureId/plots',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(p.createPlot)

);


// Update plot.

r.patch(

  '/plots/:id',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(p.updatePlot)

);


// Change plot status.
//
// Supported statuses:
// - available
// - held
// - booked
// - sold
// - blocked

r.patch(

  '/plots/:id/status',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(p.changePlotStatus)

);


// ==========================================
// 8. LAYOUT MANAGEMENT
// ==========================================

r.get(
  '/ventures/:ventureId/layouts',
  wrap(l.listLayouts)
);


r.post(

  '/ventures/:ventureId/layouts',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(l.createLayout)

);


r.patch(

  '/layouts/:id',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(l.updateLayout)

);


// Submit layout.

r.post(

  '/layouts/:id/submit',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(l.submitLayout)

);


// Publish layout.

r.post(
  '/layouts/:id/publish',
  permit('super_admin'),
  wrap(l.publishLayout)
);


// ==========================================
// 9. DOCUMENT MANAGEMENT
// ==========================================

r.post(

  '/documents',

  permit(
    'super_admin',
    'company_admin'
  ),

  upload.single('file'),

  wrap(m.uploadDocument)

);


r.get(
  '/ventures/:ventureId/documents',
  wrap(m.listDocuments)
);


r.get(
  '/documents/:id/download',
  wrap(m.downloadDocument)
);


// ==========================================
// 10. CAD IMPORT JOBS
// ==========================================

r.get(
  '/ventures/:ventureId/cad-jobs',
  wrap(m.cadJobs)
);


// ==========================================
// 11. ENQUIRIES
// ==========================================

r.get(
  '/enquiries',
  wrap(o.listEnquiries)
);


r.patch(

  '/enquiries/:id',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(o.updateEnquiry)

);


// ==========================================
// 12. SITE VISITS
// ==========================================

r.get(
  '/site-visits',
  wrap(o.listVisits)
);


r.patch(

  '/site-visits/:id',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(o.updateVisit)

);


// ==========================================
// 13. BOOKINGS
// ==========================================

r.get(
  '/bookings',
  wrap(o.listBookings)
);


r.patch(

  '/bookings/:id',

  permit(
    'super_admin',
    'company_admin'
  ),

  wrap(o.bookingAction)

);


// ==========================================
// 14. AUDIT LOGS
// ==========================================

r.get(
  '/audit-logs',
  permit('super_admin'),
  wrap(d.auditLogs)
);


// ==========================================
// 15. CAD UPLOAD AND PREVIEW
// ==========================================

r.post(

  '/ventures/:ventureId/cad-preview',

  permit('super_admin'),

  upload.single('file'),

  wrap(cad.preview)

);


// ==========================================
// 16. RESUME CAD IMPORT
// ==========================================

r.get(
  '/cad-preview/:jobId',
  permit('super_admin'),
  wrap(cad.getPreview)
);


// ==========================================
// 17. SAVE CAD VISUAL DESIGN
// ==========================================

// Existing approved CAD roads,
// parks, boundaries and labels.

r.post(
  '/ventures/:ventureId/cad-visuals',
  permit('super_admin'),
  wrap(cad.saveVisuals)
);


// ==========================================
// 18. COMMIT CAD LAYOUT
// ==========================================

r.post(
  '/ventures/:ventureId/cad-commit',
  permit('super_admin'),
  wrap(cad.commit)
);


// ==========================================
// 19. IMAGE LAYOUT UPLOAD
// ==========================================

// Upload image directly without DXF.

r.post(

  '/ventures/:ventureId/image-layout',

  permit(
    'super_admin',
    'company_admin'
  ),

  upload.single('file'),

  wrap(createImageLayout)

);


// ==========================================
// EXPORT ROUTER
// ==========================================

export default r;