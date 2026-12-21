import { rows } from '../config/db.js';


export const Venture = {

  // ========================================
  // FIND VENTURE BY ID
  // ========================================

  find: id => rows(
    `
    SELECT

      v.*,

      c.name AS company_name,

      pc.name AS category_name,

      pc.kind AS category_kind

    FROM ventures v

    JOIN companies c
      ON c.id = v.company_id

    LEFT JOIN property_categories pc
      ON pc.code = v.category

    WHERE v.id = ?
    `,
    [id]
  ),


  // ========================================
  // PUBLIC WEBSITE VENTURES
  // ========================================

  publicList: () => rows(
    `
    SELECT

      v.id,

      v.company_id,

      v.category,

      pc.name AS category_name,

      pc.kind AS category_kind,

      v.name,

      v.slug,

      v.description,

      v.city,

      v.district,

      v.state,

      v.locality,

      v.latitude,

      v.longitude,

      v.starting_price,

      v.area_acres,

      v.approval_type,

      v.approval_number,

      c.name AS developer_name,


      (
        SELECT d.id

        FROM documents d

        WHERE d.venture_id = v.id

        AND d.kind = 'photo'

        AND d.visibility = 'public'

        ORDER BY d.id DESC

        LIMIT 1

      ) AS photo_id,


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


    WHERE v.publication_status = 'published'

    AND v.submission_status = 'approved'

    AND c.status = 'approved'

    AND (

      ?

      OR NOT EXISTS (

        SELECT 1

        FROM layout_versions l

        WHERE l.venture_id = v.id

        AND JSON_EXTRACT(
          l.alignment_metadata,
          '$.demo'
        ) = true

      )

    )

    ORDER BY v.published_at DESC
    `,
    [
      process.env.NODE_ENV === 'development' &&
      process.env.CAD_DEMO_ENABLED === 'true'
        ? 1
        : 0
    ]
  )

};