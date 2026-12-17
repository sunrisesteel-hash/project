// Seed akun awal SEKALI: buka /api/setup?token=<SETUP_TOKEN> setelah schema.sql dijalankan.
import bcrypt from 'bcryptjs';
import { getPool } from './_lib/db.js';

const SEED = [
  ['U001', 'admin', 'admin2026', 'admin', 'Budi Santoso', 'Laki-laki', 'HSE Superintendent', 'HSE'],
  ['U002', 'pengguna', 'edudigital', 'pengguna', 'Rina Marlina', 'Perempuan', 'Production Supervisor', 'Produksi'],
  ['U003', 'operator', 'edudigital', 'operator', 'Dedi Kurniawan', 'Laki-laki', 'HSE Project Officer', 'HSE'],
  ['U004', 'approval', 'edudigital', 'approval', 'Ir. Hendra Wijaya', 'Laki-laki', 'Plant Manager', 'Management'],
];

export default async function handler(req, res) {
  if (!process.env.SETUP_TOKEN || req.query.token !== process.env.SETUP_TOKEN) return res.status(403).json({ ok: false, error: 'Forbidden' });
  try {
    const db = getPool();
    const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM users');
    if (n > 0) return res.json({ ok: true, data: 'User sudah ada, seed dilewati.' });
    for (const [code, username, pass, type, nama, jk, jab, dept] of SEED) {
      await db.execute(
        'INSERT INTO users (code, username, password_hash, type, nama, jenis_kelamin, jabatan, departemen) VALUES (?,?,?,?,?,?,?,?)',
        [code, username, await bcrypt.hash(pass, 10), type, nama, jk, jab, dept]
      );
    }
    res.json({ ok: true, data: '4 akun awal dibuat. Segera ganti password di menu Manajemen User.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: 'Seed gagal. Cek koneksi TiDB & schema.' });
  }
}
