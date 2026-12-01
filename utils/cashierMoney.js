const { invalid, conflict } = require('./masterData');
const MAX = 2147483647;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const paymentTypes = ['cod', 'cash', 'credit_card', 'debit_card', 'e_wallet'];
function integer(value, min = 0) {
  if (!['string', 'number'].includes(typeof value) || !/^\d+$/.test(String(value))) throw invalid('Expected an integer');
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > MAX) throw invalid('Integer outside allowed range');
  return number;
}
const sum = (values) => integer(values.reduce((total, value) => total + integer(value), 0));
const multiply = (a, b) => integer(integer(a) * integer(b));
const percent = (amount, rate) => {
  const value = integer(rate);
  if (value > 100) throw invalid('Percentage exceeds 100');
  return Math.floor((integer(amount) * value + 50) / 100);
};
function id(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw invalid('Invalid resource ID');
  return value.toLowerCase();
}
function normalizeOrder(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) throw invalid('Products must contain 1–100 lines');
  return items.map(item => {
    const qty = integer(item?.qty, 1);
    const addons = item?.addons === undefined ? [] : item.addons;
    if (!Array.isArray(addons) || addons.length > 30) throw invalid('Invalid addons');
    const seen = new Set();
    return { id: id(item?.id), qty, addons: addons.map(entry => {
      const addonId = id(entry?.id);
      if (seen.has(addonId)) throw invalid('Duplicate addon in product line');
      seen.add(addonId);
      return { id: addonId, qty: integer(entry?.qty, 1) };
    }) };
  });
}
function discountIds(entries = []) {
  if (!Array.isArray(entries) || entries.length > 30) throw invalid('Invalid discounts');
  const ids = entries.map(entry => id(entry?.id));
  if (new Set(ids).size !== ids.length) throw invalid('Duplicate discount');
  return ids.sort();
}
function orderTotals(lines, taxes) {
  const subtotal = sum(lines.flatMap(line => [line.subtotal, ...line.addons.map(a => a.subtotal)]));
  const applied = taxes.map(t => ({ id: t.id, name: t.name, desc: t.desc, percentage: t.percentage, amount: percent(subtotal, t.percentage) }));
  const total_tax = sum(applied.map(t => t.amount));
  return { subtotal, total_tax, total_discount: 0, total: sum([subtotal, total_tax]), taxes: applied };
}
function discountTotals(order, discounts, now) {
  const applied = discounts.map(d => {
    if (!(new Date(d.start_date) <= now && now <= new Date(d.end_date))) throw invalid('Discount outside its validity period');
    return { id: d.id, name: d.name, desc: d.desc, percentage: d.percentage, start_date: d.start_date, end_date: d.end_date, amount: percent(order.subtotal, d.percentage) };
  });
  const total_discount = sum(applied.map(d => d.amount));
  if (sum(applied.map(d => d.percentage)) > 100 || total_discount > order.subtotal) throw invalid('Combined discount exceeds subtotal');
  return { total_discount, total: sum([order.subtotal, order.total_tax]) - total_discount, discounts: applied };
}
function paymentValues(type, amount, total) {
  total = integer(total);
  if (!paymentTypes.includes(type)) throw invalid('Invalid payment method');
  if (type === 'cod') {
    if (amount != null && integer(amount) !== 0) throw invalid('COD must remain unpaid');
    return { payment_type: type, payment_amount: 0, return_amount: 0, status_payment: 'pending', settled_at: null };
  }
  const paid = integer(amount);
  if (paid < total || (type !== 'cash' && paid !== total)) throw invalid('Payment amount does not match total');
  return { payment_type: type, payment_amount: paid, return_amount: paid - total, status_payment: 'settlement' };
}
function assertPending(order) {
  if (order.status_payment !== 'pending') throw conflict('Only pending transactions can be changed');
}
function summarize(orders, lines) {
  const payments = Object.fromEntries(paymentTypes.filter(type => type !== 'cod').map(type => [type, 0]));
  for (const order of orders) {
    if (order.status_payment !== 'settlement' || !Object.hasOwn(payments, order.payment_type)) throw conflict('Invalid settlement record');
    payments[order.payment_type] = sum([payments[order.payment_type], order.total]);
  }
  return { total_transaction: integer(orders.length), total_product: sum(lines.map(line => line.qty)), total_income: sum(orders.map(order => order.total)), total_tax: sum(orders.map(order => order.total_tax)), total_discount: sum(orders.map(order => order.total_discount)), payments };
}
module.exports = { integer, sum, multiply, percent, normalizeOrder, discountIds, orderTotals, discountTotals, paymentValues, assertPending, summarize, paymentTypes };
