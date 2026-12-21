
import mysql from 'mysql2/promise';
import 'dotenv/config';

const host = process.env.MYSQL_HOST || '127.0.0.1';

export const pool = mysql.createPool({
  host,

  port: Number(process.env.MYSQL_PORT || 3306),

  user: process.env.MYSQL_USER || 'root',

  password: process.env.MYSQL_PASSWORD,

  database: process.env.MYSQL_DATABASE || 'onefeet',

  waitForConnections: true,

  connectionLimit: 10,

  queueLimit: 0,

  decimalNumbers: true,

  timezone: 'Z',

  // Enable RSA public key retrieval only
  // for trusted local development
  allowPublicKeyRetrieval:
    process.env.NODE_ENV === 'development' &&
    ['localhost', '127.0.0.1'].includes(host),
});

// Execute SQL queries
export async function rows(sql, args = []) {
  const [out] = await pool.execute(sql, args);

  return out;
}

// Execute database transactions
export async function transaction(fn) {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const result = await fn(conn);

    await conn.commit();

    return result;
  } catch (e) {
    await conn.rollback();

    throw e;
  } finally {
    conn.release();
  }
}
