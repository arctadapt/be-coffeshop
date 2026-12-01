const multer = require('multer');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createImageStorage, BLOB_NAME } = require('../utils/imageStorage');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 50, parts: 51 } });
const storage = () => createImageStorage();
const saveFile = buffer => storage().save(buffer);
const deleteFile = value => storage().remove(value);
async function serveBlobImage(req, res, next) {
  const name = req.params.name;
  if (!BLOB_NAME.test(name)) return next();
  try {
    const image = await storage().read(name);
    if (!image) return next({ status: 404 });
    res.set({ 'Content-Type': image.contentType, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=300' });
    await pipeline(Readable.fromWeb(image.stream), res);
  } catch (error) { next(error); }
}
module.exports = { upload, saveFile, deleteFile, serveBlobImage };
