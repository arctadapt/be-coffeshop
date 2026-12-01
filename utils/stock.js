let self = {};

self.getStockStatus = (stock, minimum) => {
  if (stock === 0) return "empty";
  if (stock < minimum) return "restock";
  return "safe";
};

module.exports = self;
