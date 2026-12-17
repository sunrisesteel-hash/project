import mysql from 'mysql2/promise';

let pool;
export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.TIDB_HOST,
      port: Number(process.env.TIDB_PORT || 4000),
      user: process.env.TIDB_USER,
      password: process.env.TIDB_PASSWORD,
      database: process.env.TIDB_DATABASE,
      ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      waitForConnections: true,
      connectionLimit: 3,
      enableKeepAlive: true,
      dateStrings: true, // DATE kembali sebagai 'YYYY-MM-DD'
    });
  }
  return pool;
}
