import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import { rows, transaction } from '../config/db.js';
import { assert } from '../utils/errors.js';
import {
  sendOtp,
  otpConfig,
} from '../services/otp.service.js';

// ========================================
// VALIDATE MOBILE NUMBER
// ========================================

const phoneOf = (value) => {
  const phone = String(value ?? '')
    .trim()
    .replace(/^\+91/, '');

  assert(
    /^[6-9]\d{9}$/.test(phone),
    400,
    'Enter a valid Indian mobile number'
  );

  return phone;
};

// ========================================
// GENERATE SECURE OTP DIGEST
// ========================================

const digest = (phone, nonce, code) =>
  crypto
    .createHmac(
      'sha256',
      process.env.OTP_SECRET ||
        process.env.JWT_SECRET
    )
    .update(phone + ':' + nonce + ':' + code)
    .digest('hex');

// ========================================
// REQUEST MOBILE OTP
// ========================================

export async function requestOtp(req, res) {
  const phone = phoneOf(req.body.phone);

  // Validate SMS gateway configuration
  otpConfig();

  // Generate a random four-digit OTP
  const code = String(
    crypto.randomInt(1000, 10000)
  );

  const nonce = crypto.randomUUID();

  await transaction(async (connection) => {
    // Create OTP record if not already existing
    await connection.execute(
      `
      INSERT IGNORE INTO phone_otp_challenges
      (
        phone,
        digest,
        nonce,
        expires_at,
        sent_at,
        window_started,
        sends
      )
      VALUES (
        ?,
        ?,
        ?,
        NOW(),
        DATE_SUB(NOW(), INTERVAL 2 MINUTE),
        NOW(),
        0
      )
      `,
      [
        phone,
        digest(phone, nonce, code),
        nonce,
      ]
    );

    // Lock the OTP record during validation
    const [[record]] = await connection.execute(
      `
      SELECT *,
        TIMESTAMPDIFF(
          SECOND,
          sent_at,
          NOW()
        ) AS age,

        TIMESTAMPDIFF(
          SECOND,
          window_started,
          NOW()
        ) AS window_age

      FROM phone_otp_challenges
      WHERE phone = ?
      FOR UPDATE
      `,
      [phone]
    );

    // Minimum 60-second resend interval
    assert(
      record.age >= 60,
      429,
      'Wait 60 seconds before requesting another OTP'
    );

    // Maximum five requests per hour
    assert(
      record.window_age >= 3600 ||
        record.sends < 5,
      429,
      'Too many OTP requests. Try later.'
    );

    // Update OTP record
    await connection.execute(
      `
      UPDATE phone_otp_challenges
      SET
        digest = ?,
        nonce = ?,
        expires_at = DATE_ADD(
          NOW(),
          INTERVAL 5 MINUTE
        ),
        sent_at = NOW(),
        attempts = 0,
        usable = FALSE,
        sends = ?,
        window_started = IF(
          ?,
          NOW(),
          window_started
        )
      WHERE phone = ?
      `,
      [
        digest(phone, nonce, code),
        nonce,

        record.window_age >= 3600
          ? 1
          : record.sends + 1,

        record.window_age >= 3600,

        phone,
      ]
    );
  });

  // Send OTP through SMS gateway
  try {
    await sendOtp(phone, code);

    // Enable verification only after the
    // provider response is accepted
    await rows(
      `
      UPDATE phone_otp_challenges
      SET usable = TRUE
      WHERE phone = ?
      AND nonce = ?
      `,
      [phone, nonce]
    );
  } catch {
    assert(
      false,
      502,
      'Unable to send verification code. Try again later.'
    );
  }

  // Successful API response
  res.json({
    message: 'OTP sent',
    expiresIn: 300,
    resendAfter: 60,
  });
}

// ========================================
// VERIFY MOBILE OTP
// ========================================

export async function verifyOtp(req, res) {
  const phone = phoneOf(req.body.phone);

  const code = String(
    req.body.otp || ''
  );

  // Validate four-digit OTP
  assert(
    /^\d{4}$/.test(code),
    400,
    'Enter a four-digit OTP'
  );

  const ok = await transaction(
    async (connection) => {
      const [[record]] =
        await connection.execute(
          `
          SELECT *,
            expires_at > NOW() AS fresh
          FROM phone_otp_challenges
          WHERE phone = ?
          FOR UPDATE
          `,
          [phone]
        );

      // Reject missing, expired or used OTP
      if (
        !record ||
        !record.usable ||
        !record.fresh ||
        record.attempts >= 5
      ) {
        return false;
      }

      // Compare the secure OTP digest
      const match = crypto.timingSafeEqual(
        Buffer.from(record.digest, 'hex'),

        Buffer.from(
          digest(
            phone,
            record.nonce,
            code
          ),
          'hex'
        )
      );

      // Increment attempts and consume
      // successfully verified OTP
      await connection.execute(
        `
        UPDATE phone_otp_challenges
        SET
          attempts = attempts + 1,
          usable = ?
        WHERE phone = ?
        `,
        [
          !match && record.attempts < 4,
          phone,
        ]
      );

      return match;
    }
  );

  assert(
    ok,
    401,
    'Invalid or expired OTP'
  );

  // ======================================
  // CREATE OR GET VERIFIED CUSTOMER
  // ======================================

  const email =
    'verified-phone-' +
    phone +
    '@example.invalid';

  const hash = await bcrypt.hash(
    crypto.randomUUID(),
    12
  );

  // Separate phone-verified customers
  // from staff and demo accounts
  await rows(
    `
    INSERT INTO users
    (
      role,
      name,
      email,
      phone,
      password_hash
    )
    VALUES (
      'customer',
      ?,
      ?,
      ?,
      ?
    )
    ON DUPLICATE KEY UPDATE id = id
    `,
    [
      '1Feet customer',
      email,
      '+91' + phone,
      hash,
    ]
  );

  const [user] = await rows(
    `
    SELECT *
    FROM users
    WHERE email = ?
    `,
    [email]
  );

  // Validate customer account
  assert(
    user?.role === 'customer' &&
      user.status === 'active' &&
      user.phone === '+91' + phone,
    403,
    'Account unavailable'
  );

  // ======================================
  // GENERATE LOGIN TOKEN
  // ======================================

  const token = jwt.sign(
    {
      sub: String(user.id),
    },
    process.env.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn:
        process.env.JWT_TTL || '12h',
    }
  );

  // Return authenticated customer
  res.json({
    token,

    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      company_id: user.company_id,
    },
  });
}