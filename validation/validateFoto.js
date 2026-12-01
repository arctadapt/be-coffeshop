const { imageExtension } = require('../utils/fileSignature');
module.exports = (_, { req }) => {
  const file = req.file;
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
  const maxSize = 5 * 1024 * 1024;

  if (!file) throw new Error('File is required');

  if (!allowedTypes.includes(file.mimetype)) {
    throw new Error('File type must be jpeg, png, or webp');
  }

  if (file.size > maxSize) {
    throw new Error('File size must be less than 5MB');
  }

  if (!imageExtension(file.buffer)) throw new Error('Invalid image content');
  return true;
};
