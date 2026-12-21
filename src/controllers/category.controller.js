import { rows } from '../config/db.js';

import { assert } from '../utils/errors.js';

import { audit } from '../models/base.model.js';


// ==========================================
// GET ALL CATEGORIES
// ==========================================

export async function listCategories(req, res) {

  const data = await rows(`
    SELECT
      code,
      name,
      kind

    FROM property_categories

    ORDER BY name ASC, code ASC
  `);

  res.json({
    data
  });

}


// ==========================================
// VALIDATE CATEGORY NAME
// ==========================================

function validate(body) {

  assert(
    typeof body.name === 'string',
    400,
    'Category name is required'
  );

  const name = body.name.trim();

  assert(
    name.length >= 2 && name.length <= 100,
    400,
    'Category name must have 2–100 characters'
  );

  return name;

}


// ==========================================
// CREATE CATEGORY
// ==========================================

export async function createCategory(req, res) {

  const name = validate(req.body);

  // Automatically assign internal compatibility type.
  // No property type selection is required from admin.

  const kind = 'other';

  // Generate unique category code from name.

  const code = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/, '');

  assert(
    code && code !== 'all',
    400,
    'Use a unique category name containing English letters or numbers'
  );

  try {

    await rows(
      `
      INSERT INTO property_categories (
        code,
        name,
        kind
      )
      VALUES (?, ?, ?)
      `,
      [
        code,
        name,
        kind
      ]
    );

  } catch (error) {

    if (error.code === 'ER_DUP_ENTRY') {

      assert(
        false,
        409,
        'Category already exists'
      );

    }

    throw error;

  }


  // Save audit history.

  await audit(
    req,
    'category.create',
    'property_category',
    null,
    null,
    {
      code,
      name,
      kind
    }
  );


  res.status(201).json({
    code,
    name,
    kind
  });

}


// ==========================================
// UPDATE CATEGORY NAME
// ==========================================

export async function updateCategory(req, res) {

  const [old] = await rows(
    `
    SELECT *
    FROM property_categories
    WHERE code = ?
    `,
    [req.params.code]
  );

  assert(
    old,
    404,
    'Category not found'
  );


  const name = validate({
    ...old,
    ...req.body
  });


  // Preserve the category code and internal type.
  // Existing ventures will continue working.

  assert(
    req.body.kind === undefined,
    400,
    'Only category name can be edited'
  );


  try {

    await rows(
      `
      UPDATE property_categories
      SET name = ?
      WHERE code = ?
      `,
      [
        name,
        old.code
      ]
    );

  } catch (error) {

    if (error.code === 'ER_DUP_ENTRY') {

      assert(
        false,
        409,
        'Category name already exists'
      );

    }

    throw error;

  }


  await audit(
    req,
    'category.rename',
    'property_category',
    null,
    old,
    {
      ...old,
      name
    }
  );


  res.json({
    message: 'Category updated'
  });

}


// ==========================================
// VERIFY CATEGORY EXISTS
// ==========================================

export async function requireCategory(code) {

  const [category] = await rows(
    `
    SELECT
      code,
      name,
      kind

    FROM property_categories

    WHERE code = ?
    `,
    [
      String(code || '')
    ]
  );

  assert(
    category,
    400,
    'Invalid property category'
  );

  return category;

}