import {
  readFile
} from 'node:fs/promises';

import {
  pool
} from '../config/db.js';


// ==========================================
// LOAD MAIN DATABASE SCHEMA
// ==========================================

const sql = await readFile(

  new URL(
    '../../sql/001_schema.sql',
    import.meta.url
  ),

  'utf8'

);


// ==========================================
// DATABASE CONNECTION
// ==========================================

const conn = await pool.getConnection();


try {

  // ========================================
  // STEP 1: EXISTING DATABASE SCHEMA
  // ========================================

  for (

    const statement of sql
      .split(';')
      .map(s => s.trim())
      .filter(Boolean)

  ) {

    try {

      await conn.query(statement);

    } catch (e) {

      // Ignore existing users foreign key
      // only when already created.

      if (

        !(

          statement.startsWith(
            'ALTER TABLE users ADD CONSTRAINT'
          )

          &&

          [
            'ER_FK_DUP_NAME',
            'ER_DUP_KEYNAME'
          ].includes(e.code)

        )

      ) {

        throw e;

      }

    }

  }


  // ========================================
  // STEP 2: CHECK VENTURE CATEGORY COLUMN
  // ========================================

  const [cols] = await conn.query(
    `
    SHOW COLUMNS

    FROM ventures

    LIKE 'category'
    `
  );


  if (!cols.length) {

    await conn.query(
      `
      ALTER TABLE ventures

      ADD COLUMN category ENUM(
        'plot',
        'flat',
        'individual'
      )

      NOT NULL DEFAULT 'plot'
      `
    );

  }


  // ========================================
  // STEP 3: EXISTING OTP MIGRATION
  // ========================================

  const extra = await readFile(

    new URL(
      '../../sql/002_categories_otp.sql',
      import.meta.url
    ),

    'utf8'

  );


  for (

    const statement of extra
      .split(';')
      .map(s => s.trim())
      .filter(Boolean)

  ) {

    await conn.query(statement);

  }


  // ========================================
  // STEP 4: DYNAMIC CATEGORY MIGRATION
  // ========================================

  const categories = await readFile(

    new URL(
      '../../sql/003_property_categories.sql',
      import.meta.url
    ),

    'utf8'

  );


  for (

    const statement of categories
      .split(';')
      .map(s => s.trim())
      .filter(Boolean)

  ) {

    await conn.query(statement);

  }


  console.log(
    'Database schema ready.'
  );


} finally {

  conn.release();

  await pool.end();

}