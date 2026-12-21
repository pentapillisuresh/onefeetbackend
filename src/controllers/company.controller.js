import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

import { rows, transaction } from '../config/db.js';
import { Company } from '../models/company.model.js';
import { assert, slugify } from '../utils/errors.js';
import { audit, notify } from '../models/base.model.js';

// ============================================
// GET ALL COMPANIES
// ============================================

export async function listCompanies(req, res) {
  const data = await Company.list();

  res.json({ data });
}

// ============================================
// GET COMPANY DETAILS
// ============================================

export async function getCompany(req, res) {
  const [company] = await Company.find(req.params.id);

  assert(company, 404, 'Company not found');

  res.json({
    data: company,
    ventures: await Company.ventures(company.id),
  });
}

// ============================================
// GET LOGGED-IN COMPANY PROFILE
// ============================================

export async function myCompany(req, res) {
  const [company] = await Company.find(
    req.user.company_id
  );

  assert(company, 404, 'Company not found');

  res.json({
    data: company,
    ventures: await Company.ventures(company.id),
  });
}

// ============================================
// CREATE COMPANY FROM SUPER ADMIN
// ============================================

export async function createCompany(req, res) {
  assert(
    req.user?.role === 'super_admin',
    403,
    'Super Admin access required'
  );

  const body = req.body || {};

  // Validate and normalize input fields.
  function field(key, label, max, required = false) {
    const raw = body[key];

    assert(
      raw == null || typeof raw === 'string',
      400,
      `Invalid ${label}`
    );

    const value = (raw || '').trim();

    assert(
      !required || value.length > 0,
      400,
      `${label} is required`
    );

    assert(
      value.length <= max,
      400,
      `${label} is too long`
    );

    return value || null;
  }

  // ==========================================
  // COMPANY INFORMATION
  // ==========================================

  const name = field(
    'companyName',
    'Company name',
    200,
    true
  );

  const email = field(
    'email',
    'Email',
    190,
    true
  ).toLowerCase();

  assert(
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
    400,
    'Enter a valid email'
  );

  assert(
    !/^(demo-|verified-phone-).*@example\.invalid$/i.test(email),
    400,
    'Reserved demo email'
  );

  const phone = field('phone', 'Phone', 35);

  const website = field(
    'website',
    'Website',
    255
  );

  if (website) {
    let url;

    try {
      url = new URL(website);
    } catch {}

    assert(
      url &&
        ['http:', 'https:'].includes(url.protocol) &&
        !url.username &&
        !url.password,
      400,
      'Enter a valid HTTP or HTTPS website URL'
    );
  }

  const address = field(
    'address',
    'Address',
    4000
  );

  const registrationNo = field(
    'registrationNo',
    'Registration number',
    100
  );

  // ==========================================
  // COMPANY APPROVAL STATUS
  // ==========================================

  const status = body.status ?? 'pending';

  assert(
    ['pending', 'approved'].includes(status),
    400,
    'Choose pending or approved'
  );

  const notes = field(
    'notes',
    'Review notes',
    2000
  );

  // ==========================================
  // OPTIONAL DEVELOPER LOGIN ACCOUNT
  // ==========================================

  assert(
    body.createAccount === undefined ||
      typeof body.createAccount === 'boolean',
    400,
    'Invalid account option'
  );

  const createAccount =
    body.createAccount === true;

  let contactName = null;
  let hash = null;

  if (createAccount) {
    contactName = field(
      'contactName',
      'Contact person',
      160,
      true
    );

    const password = body.password;

    assert(
      typeof password === 'string' &&
        password.length >= 10 &&
        Buffer.byteLength(password, 'utf8') <= 72,
      400,
      'Password must have at least 10 characters and at most 72 bytes'
    );

    hash = await bcrypt.hash(password, 12);
  }

  // Generate a unique company slug.
  const slug =
    slugify(name) + '-' + crypto.randomUUID();

  // ==========================================
  // SAVE COMPANY USING TRANSACTION
  // ==========================================

  const result = await transaction(async (conn) => {
    // Check existing developer login email.
    if (createAccount) {
      const [[existing]] = await conn.execute(
        'SELECT id FROM users WHERE email=?',
        [email]
      );

      assert(
        !existing,
        409,
        'A login account already exists for this email'
      );
    }

    // Check existing company.
    const [existingCompanies] = await conn.execute(
      `SELECT id
       FROM companies
       WHERE name=? AND email=?
       LIMIT 1`,
      [name, email]
    );

    assert(
      !existingCompanies.length,
      409,
      'A company with this name and email already exists'
    );

    // Insert company.
    const [company] = await conn.execute(
      `INSERT INTO companies(
        name,
        slug,
        email,
        phone,
        website,
        address,
        registration_no,
        status,
        review_notes,
        reviewed_by,
        reviewed_at
      )
      VALUES(
        ?,?,?,?,?,?,?,?,?,?,
        IF(?='approved',NOW(),NULL)
      )`,
      [
        name,
        slug,
        email,
        phone,
        website,
        address,
        registrationNo,
        status,
        notes,
        status === 'approved'
          ? req.user.id
          : null,
        status,
      ]
    );

    const companyId = company.insertId;

    let userId = null;

    // ========================================
    // CREATE COMPANY ADMIN LOGIN IF REQUIRED
    // ========================================

    if (createAccount) {
      const [account] = await conn.execute(
        `INSERT INTO users(
          company_id,
          role,
          name,
          email,
          phone,
          password_hash
        )
        VALUES(
          ?,
          'company_admin',
          ?,?,?,?
        )`,
        [
          companyId,
          contactName,
          email,
          phone,
          hash,
        ]
      );

      userId = account.insertId;
    }

    // ========================================
    // SAVE AUDIT LOG
    // ========================================

    await conn.execute(
      `INSERT INTO audit_logs(
        actor_id,
        action,
        entity_type,
        entity_id,
        after_json,
        ip
      )
      VALUES(?,?,?,?,?,?)`,
      [
        req.user.id,
        'company.create',
        'company',
        companyId,
        JSON.stringify({
          name,
          email,
          status,
          accountCreated: createAccount,
          notes,
        }),
        req.ip || null,
      ]
    );

    return {
      id: companyId,
      userId,
      status,
    };
  });

  res.status(201).json({
    message: 'Company created successfully',
    ...result,
  });
}

// ============================================
// UPDATE COMPANY PROFILE
// ============================================

export async function updateCompany(req, res) {
  const id = req.user.company_id;

  assert(id, 403, 'Company account required');

  const {
    name,
    phone,
    website,
    address,
    registrationNo,
  } = req.body;

  const [before] = await Company.find(id);

  await rows(
    `UPDATE companies
     SET name=?,
         phone=?,
         website=?,
         address=?,
         registration_no=?
     WHERE id=?`,
    [
      name ?? before.name,
      phone ?? before.phone,
      website ?? before.website,
      address ?? before.address,
      registrationNo ?? before.registration_no,
      id,
    ]
  );

  await audit(
    req,
    'company.update',
    'company',
    id,
    before,
    req.body
  );

  res.json({
    message: 'Company updated',
  });
}

// ============================================
// REVIEW / APPROVE / SUSPEND COMPANY
// ============================================

export async function reviewCompany(req, res) {
  const { status, notes } = req.body;

  assert(
    [
      'approved',
      'rejected',
      'suspended',
      'pending',
    ].includes(status),
    400,
    'Invalid company status'
  );

  const [before] = await Company.find(
    req.params.id
  );

  assert(before, 404, 'Company not found');

  await rows(
    `UPDATE companies
     SET status=?,
         review_notes=?,
         reviewed_by=?,
         reviewed_at=NOW()
     WHERE id=?`,
    [
      status,
      notes || null,
      req.user.id,
      req.params.id,
    ]
  );

  await audit(
    req,
    'company.review',
    'company',
    before.id,
    {
      status: before.status,
    },
    {
      status,
      notes,
    }
  );

  const admins = await rows(
    `SELECT id
     FROM users
     WHERE company_id=?
     AND role='company_admin'`,
    [before.id]
  );

  for (const user of admins) {
    await notify(
      user.id,
      'company_review',
      'Company review updated',
      `Company status: ${status}`,
      before.id
    );
  }

  res.json({
    message: 'Company reviewed',
  });
}