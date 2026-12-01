const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { imageExtension } = require('./fileSignature');
const IMAGE_NAME = /^[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i;
const BLOB_NAME = /^blob-[0-9a-f-]{36}\.(?:jpg|png|webp)$/i;
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const localDir = path.resolve(__dirname, '../public/uploads');
const namespace = 'coffee-shop/images/';
const blobSdk = () => import('@vercel/blob');
const invalidImage = () => Object.assign(new Error('Invalid image'), { status: 422 });

function ownedName(value, origin) {
  if (typeof value !== 'string') return null;
  if (IMAGE_NAME.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.origin !== new URL(origin).origin || url.search || url.hash || !url.pathname.startsWith('/uploads/')) return null;
    const name = url.pathname.slice('/uploads/'.length);
    return IMAGE_NAME.test(name) ? name : null;
  } catch { return null; }
}

function createImageStorage({ env = process.env, sdk = blobSdk, directory = localDir, id = randomUUID } = {}) {
  const driver = env.IMAGE_STORAGE_DRIVER || 'local';
  const origin = (env.PUBLIC_API_ORIGIN || 'http://localhost:3001').replace(/\/$/, '');
  const options = () => ({ token: env.BLOB_READ_WRITE_TOKEN });
  async function save(buffer) {
    const ext = imageExtension(buffer);
    if (!ext || buffer.length > 5 * 1024 * 1024) throw invalidImage();
    if (env.NODE_ENV === 'test') return 'http://localhost/uploads/dummy.png';
    const name = `${driver === 'blob' ? 'blob-' : ''}${id()}${ext}`;
    if (driver === 'blob') {
      const client = await sdk();
      await client.put(namespace + name, buffer, { ...options(), access: 'private', contentType: MIME[ext], addRandomSuffix: false, allowOverwrite: false });
    } else {
      if (driver !== 'local') throw new Error('Unsupported image storage driver');
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(path.join(directory, name), buffer, { flag: 'wx' });
    }
    return `${origin}/uploads/${name}`;
  }
  async function remove(value) {
    const name = ownedName(value, origin);
    if (!name || env.NODE_ENV === 'test' || name === 'dummy.png') return;
    if (BLOB_NAME.test(name)) {
      if (driver !== 'blob') throw new Error('Blob storage unavailable');
      await (await sdk()).del(namespace + name, options());
    } else {
      await fs.unlink(path.join(directory, name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  async function read(name) {
    if (!BLOB_NAME.test(name) || driver !== 'blob') return null;
    const result = await (await sdk()).get(namespace + name, { ...options(), access: 'private' });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return { stream: result.stream, contentType: MIME[path.extname(name).toLowerCase()] };
  }
  return { save, remove, read };
}
module.exports = { createImageStorage, ownedName, BLOB_NAME };
