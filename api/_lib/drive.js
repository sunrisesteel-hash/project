// Upload ke Google Drive lewat jembatan Apps Script (gas/Code.gs).
// Folder tujuan: My Drive > Sunrise Steel > HSE > Development > foto
export async function uploadToDrive({ fileName, mimeType, data }) {
  const res = await fetch(process.env.GAS_UPLOAD_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret: process.env.GAS_UPLOAD_SECRET, fileName, mimeType, data }),
    redirect: 'follow',
  });
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || 'Upload ke Drive gagal');
  return json; // { fileId, size }
}
