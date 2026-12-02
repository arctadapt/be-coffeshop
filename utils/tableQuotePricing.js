const money = require('./cashierMoney');
const { invalid } = require('./masterData');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw invalid('Invalid item ID');
  return value.toLowerCase();
}
function normalize(lines) {
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 50) throw invalid('Select 1–50 items');
  let totalQty = 0;
  const seen = new Set();
  return lines.map(line => {
    if (!line || !Number.isInteger(line.qty) || line.qty < 1 || line.qty > 99 || !Array.isArray(line.addon_ids) || line.addon_ids.length > 30) throw invalid('Invalid cart line');
    const id = uuid(line.product_id), addonIds = line.addon_ids.map(uuid).sort();
    if (new Set(addonIds).size !== addonIds.length) throw invalid('Duplicate option');
    const key = JSON.stringify([id, ...addonIds]);
    if (seen.has(key)) throw invalid('Duplicate cart line');
    seen.add(key);
    totalQty += line.qty;
    if (totalQty > 300) throw invalid('Maximum 300 items per checkout');
    return { id, qty: line.qty, addonIds };
  });
}
function calculate(items, products, taxes) {
  const byId = new Map(products.map(p => [p.id, p]));
  const priced = items.map(item => {
    const p = byId.get(item.id);
    if (!p) throw invalid('Product is no longer available');
    const choices = p.addons || [];
    const requiredTypes = new Set(choices.map(a => a.type));
    const selectedTypes = new Set();
    const addons = item.addonIds.map(id => {
      const a = choices.find(option => option.id === id);
      if (!a || selectedTypes.has(a.type)) throw invalid('Invalid or conflicting option');
      selectedTypes.add(a.type);
      const price = money.integer(a.price);
      return { id: a.id, name: a.name, type: a.type, price, qty: item.qty, subtotal: money.multiply(price, item.qty) };
    });
    if (selectedTypes.size !== requiredTypes.size) throw invalid('Select one option from each group');
    const price = money.integer(p.price), subtotal = money.multiply(price, item.qty);
    return { id: p.id, name: p.name, qty: item.qty, price, subtotal, addons, line_total: money.sum([subtotal, ...addons.map(a => a.subtotal)]) };
  });
  const totals = money.orderTotals(priced, taxes);
  return { lines: priced.map(({name,qty,addons,line_total}) => ({ name, qty, options: addons.map(a => a.name), line_total })), subtotal: totals.subtotal, taxes: totals.taxes.map(({name,percentage,amount}) => ({name,percentage,amount})), total_tax: totals.total_tax, total: totals.total };
}
module.exports = { normalize, calculate };
