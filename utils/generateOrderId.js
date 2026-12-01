const { randomUUID } = require('node:crypto');
module.exports = fullName => {
  const prefix = String(fullName || 'ORDER').trim().split(/\s+/).map(word => word.slice(0, 2)).join('').replace(/[^a-z0-9]/gi, '').slice(0, 12).toUpperCase() || 'ORDER';
  return `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID()}`;
};
