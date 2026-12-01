const { saveFile, deleteFile } = require('../middleware/upload');

async function cleanup(path) {
  try { await deleteFile(path); } catch { console.error('Master image cleanup failed'); }
}

// Never delete the previous image before the database write succeeds.
async function withMasterImage(req, previous, persist) {
  if (!req.file) return persist(previous);
  const next = await saveFile(req.file.buffer, req.file.originalname, req);
  let result;
  try { result = await persist(next); }
  catch (error) { if (next !== previous) await cleanup(next); throw error; }
  if (previous && previous !== next) await cleanup(previous);
  return result;
}
module.exports = { withMasterImage };
