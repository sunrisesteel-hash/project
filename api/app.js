import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getPool } from './_lib/db.js';
import { uploadToDrive } from './_lib/drive.js';

export const config = { api: { bodyParser: { sizeLimit: '4mb' } } };

// Alur status: dari status -> status berikutnya, dan role yang boleh (admin selalu boleh)
const FLOW = {
  Open: { to: ['Receive'], role: 'operator' },
  Receive: { to: ['Approve'], role: 'approval' },
  Approve: { to: ['Proses'], role: 'operator' },
  Proses: { to: ['Revisi', 'Finish'], role: 'operator' },
  Revisi: { to: ['Proses'], role: 'operator' },
};
const TYPES = ['admin', 'pengguna', 'operator', 'approval'];

const err = (status, message) => Object.assign(new Error(message), { status });
const ok = (res, data) => res.json({ ok: true, data });
const need = (u, ...roles) => { if (u.type !== 'admin' && !roles.includes(u.type)) throw err(403, 'Akses ditolak.'); };
const pad = (prefix, n, len) => prefix + String(n).padStart(len, '0');
const todayWIB = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const isUrl = (s) => /^https?:\/\/\S+$/.test(s || '');

function getUser(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)hse_token=([^;]+)/);
  if (!m) return null;
  try { return jwt.verify(m[1], process.env.JWT_SECRET); } catch { return null; }
}
const userOut = (r) => ({
  Id_User: r.code, username: r.username, Type: r.type, Nama: r.nama,
  Jenis_Kelamin: r.jenis_kelamin, Jabatan: r.jabatan, Departemen: r.departemen,
});

// Upload gambar base64 -> Google Drive, simpan metadata/link di TiDB, kembalikan thumb URL
async function saveImage(dataUrl, name, refTable, refId) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw err(400, 'Format gambar tidak valid.');
  if (m[2].length > 1_200_000) throw err(400, 'Ukuran gambar terlalu besar.');
  let up;
  try { up = await uploadToDrive({ fileName: name, mimeType: m[1], data: m[2] }); }
  catch (e) { console.error(e); throw err(502, 'Upload ke Drive gagal: ' + e.message); }
  const { fileId, size } = up;
  const fileUrl = `https://drive.google.com/file/d/${fileId}/view`;
  const thumbUrl = `https://drive.google.com/thumbnail?id=${fileId}&sz=w1000`;
  await getPool().execute(
    `INSERT INTO files (drive_file_id, file_name, mime_type, size_bytes, file_url, thumb_url, ref_table, ref_id)
     VALUES (?,?,?,?,?,?,?,?)`,
    [fileId, name, m[1], size, fileUrl, thumbUrl, refTable, refId]
  );
  return thumbUrl;
}

async function getSettings(db) {
  const [rows] = await db.query('SELECT k, v FROM settings');
  const s = { login_logo: '', login_bg: '' };
  rows.forEach((r) => { s[r.k] = r.v || ''; });
  return s;
}

export default async function handler(req, res) {
  if (req.method === 'GET') return ok(res, { app: 'HSE Project and Development API' });
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const { action, ...p } = req.body || {};
    const db = getPool();

    // ---------- Publik ----------
    if (action === 'getSettings') return ok(res, await getSettings(db));

    if (action === 'login') {
      const [[u]] = await db.execute('SELECT * FROM users WHERE username = ?', [String(p.username || '').trim().toLowerCase()]);
      if (!u || !(await bcrypt.compare(String(p.password || ''), u.password_hash))) throw err(401, 'Username atau password salah.');
      const token = jwt.sign({ id: u.id, type: u.type, nama: u.nama }, process.env.JWT_SECRET, { expiresIn: '8h' });
      res.setHeader('Set-Cookie', `hse_token=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800`);
      return ok(res, { user: userOut(u) });
    }

    if (action === 'logout') {
      res.setHeader('Set-Cookie', 'hse_token=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
      return ok(res, true);
    }

    // ---------- Wajib login ----------
    const user = getUser(req);
    if (!user) throw err(401, 'Sesi berakhir, silakan login ulang.');

    if (action === 'me') {
      const [[u]] = await db.execute('SELECT * FROM users WHERE id = ?', [user.id]);
      if (!u) throw err(401, 'Akun tidak ditemukan.');
      return ok(res, { user: userOut(u) });
    }

    if (action === 'getAllData') {
      const [pr] = await db.query('SELECT * FROM projects ORDER BY id DESC');
      const [fl] = await db.query("SELECT ref_id, thumb_url FROM files WHERE ref_table = 'projects' ORDER BY id");
      const [rm] = await db.query(
        `SELECT r.id, r.tanggal, r.status_project, p.code, p.nama_project
         FROM reminders r JOIN projects p ON p.id = r.project_id ORDER BY r.tanggal DESC, r.id DESC`
      );
      const users = user.type === 'admin' ? (await db.query('SELECT * FROM users ORDER BY id'))[0].map(userOut) : [];
      return ok(res, {
        users,
        projects: pr.map((r) => ({
          Tanggal: r.tanggal, id_project: r.code, Nama_Project: r.nama_project, Deskripsi: r.deskripsi,
          Link_Drive: r.link_drive, Estimasi_Dibutuhkan: r.estimasi, Status: r.status, Created_By: r.created_by,
          Fotos: fl.filter((f) => String(f.ref_id) === String(r.id)).map((f) => f.thumb_url),
        })),
        reminders: rm.map((r) => ({
          Id_Reminder: pad('R', r.id, 4), Tanggal: r.tanggal, id_project: r.code,
          Nama_Project: r.nama_project, Status_Project: r.status_project,
        })),
        settings: await getSettings(db),
      });
    }

    if (action === 'createProject') {
      need(user, 'pengguna');
      const pj = p.project || {};
      if (!pj.Nama_Project?.trim() || !pj.Deskripsi?.trim()) throw err(400, 'Nama dan deskripsi project wajib diisi.');
      if (!isUrl(pj.Link_Drive)) throw err(400, 'Link Google Drive tidak valid.');
      if (!isDate(pj.Tanggal) || !isDate(pj.Estimasi_Dibutuhkan)) throw err(400, 'Tanggal tidak valid.');
      const fotos = Array.isArray(pj.Fotos) ? pj.Fotos.slice(0, 3) : [];

      const [ins] = await db.execute(
        `INSERT INTO projects (tanggal, nama_project, deskripsi, link_drive, estimasi, status, created_by)
         VALUES (?,?,?,?,?, 'Open', ?)`,
        [pj.Tanggal, pj.Nama_Project.trim(), pj.Deskripsi.trim(), pj.Link_Drive, pj.Estimasi_Dibutuhkan, user.nama]
      );
      const code = pad('P', ins.insertId, 4);
      await db.execute('UPDATE projects SET code = ? WHERE id = ?', [code, ins.insertId]);
      for (let i = 0; i < fotos.length; i++) await saveImage(fotos[i], `${code}_Foto_${i + 1}.jpg`, 'projects', ins.insertId);
      await db.execute('INSERT INTO reminders (tanggal, project_id, status_project) VALUES (?,?, ?)', [pj.Estimasi_Dibutuhkan, ins.insertId, 'Open']);
      return ok(res, { id_project: code });
    }

    if (action === 'updateProjectStatus') {
      const [[pr]] = await db.execute('SELECT id, status FROM projects WHERE code = ?', [p.id_project]);
      if (!pr) throw err(404, 'Project tidak ditemukan.');
      const f = FLOW[pr.status];
      if (!f || !f.to.includes(p.newStatus)) throw err(400, 'Perubahan status tidak valid.');
      need(user, f.role);
      await db.execute('UPDATE projects SET status = ? WHERE id = ?', [p.newStatus, pr.id]);
      await db.execute('INSERT INTO reminders (tanggal, project_id, status_project) VALUES (?,?,?)', [todayWIB(), pr.id, p.newStatus]);
      return ok(res, { id_project: p.id_project, newStatus: p.newStatus });
    }

    // ---------- Khusus admin ----------
    need(user); // hanya admin yang lolos tanpa role tambahan

    if (action === 'createUser' || action === 'updateUser') {
      const u = p.user || {};
      const username = String(u.username || '').trim().toLowerCase();
      if (!username || !u.Nama?.trim() || !TYPES.includes(u.Type)) throw err(400, 'Data user tidak lengkap.');
      const vals = [u.Type, u.Nama.trim(), u.Jenis_Kelamin || '', u.Jabatan || '', u.Departemen || ''];
      try {
        if (action === 'createUser') {
          if (!u.password) throw err(400, 'Password wajib diisi.');
          const [ins] = await db.execute(
            'INSERT INTO users (username, password_hash, type, nama, jenis_kelamin, jabatan, departemen) VALUES (?,?,?,?,?,?,?)',
            [username, await bcrypt.hash(String(u.password), 10), ...vals]
          );
          const code = pad('U', ins.insertId, 3);
          await db.execute('UPDATE users SET code = ? WHERE id = ?', [code, ins.insertId]);
          return ok(res, { Id_User: code });
        }
        const sql = 'UPDATE users SET username=?, type=?, nama=?, jenis_kelamin=?, jabatan=?, departemen=?';
        const args = [username, ...vals];
        const [r] = u.password
          ? await db.execute(sql + ', password_hash=? WHERE code=?', [...args, await bcrypt.hash(String(u.password), 10), u.Id_User])
          : await db.execute(sql + ' WHERE code=?', [...args, u.Id_User]);
        if (!r.affectedRows) throw err(404, 'User tidak ditemukan.');
        return ok(res, { Id_User: u.Id_User });
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') throw err(409, 'Username sudah dipakai.');
        throw e;
      }
    }

    if (action === 'deleteUser') {
      if (p.Id_User === 'U001') throw err(400, 'User default tidak dapat dihapus.');
      await db.execute('DELETE FROM users WHERE code = ? AND id <> ?', [p.Id_User, user.id]);
      return ok(res, true);
    }

    if (action === 'saveSettings') {
      const s = p.settings || {};
      const out = {};
      for (const key of ['login_logo', 'login_bg']) {
        let v = String(s[key] || '');
        if (v.startsWith('data:image')) v = await saveImage(v, key === 'login_logo' ? 'CUSTOM_LOGIN_LOGO.png' : 'CUSTOM_LOGIN_BG.jpg', 'settings', 0);
        else if (v && !isUrl(v)) throw err(400, 'URL gambar tidak valid.');
        out[key] = v;
        await db.execute('INSERT INTO settings (k, v) VALUES (?,?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [key, v]);
      }
      return ok(res, out);
    }

    throw err(400, 'Action tidak dikenali: ' + action);
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ ok: false, error: e.status ? e.message : 'Terjadi kesalahan server.' });
  }
}
