const { integer } = require('./cashierMoney');
const { invalid } = require('./masterData');
function pagination(query = {}) {
  const page = integer(query.page ?? 1, 1);
  const limit = integer(query.limit ?? 25, 1);
  const offset = (page - 1) * limit;
  if (limit > 100 || offset > 2147483647) throw invalid('Invalid pagination range');
  return { page, limit, offset };
}
module.exports = { pagination };
