// Upload ke Google Drive lewat jembatan Apps Script (gas/Code.gs).
// Folder tujuan: My Drive > Sunrise Steel > HSE > Development > foto
export async function uploadToDrive({ fileName, mimeType, data }) {
  if (!process.env.GAS_UPLOAD_URL || !process.env.GAS_UPLOAD_SECRET) {
    throw new Error('GAS_UPLOAD_URL / GAS_UPLOAD_SECRET belum diisi di Vercel (lalu Redeploy)');
  }
  const res = await fetch(process.env.GAS_UPLOAD_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret: process.env.GAS_UPLOAD_SECRET, fileName, mimeType, data }),
    redirect: 'follow',
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch {
    throw new Error('Respons Apps Script bukan JSON. Pastikan Web app di-deploy dengan akses "Anyone" dan URL berakhiran /exec');
  }
  if (!json.ok) {
    throw new Error(json.error === 'Unauthorized'
      ? 'GAS_UPLOAD_SECRET di Vercel tidak sama dengan SECRET di Code.gs'
      : (json.error || 'Upload ke Drive gagal'));
  }
  return json; // { fileId, size }
}
