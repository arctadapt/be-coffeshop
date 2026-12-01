// Shared master-data invariants. Controllers still own persistence and responses.
const pickDefined = (body, fields) => Object.fromEntries(fields
  .filter(field => body[field] !== undefined)
  .map(field => [field, body[field]]));
const conflict = message => Object.assign(new Error(message), { status: 409 });
const invalid = message => Object.assign(new Error(message), { status: 422 });
function assertDateRange(start, end) {
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) throw invalid('End date must be after start date');
}
function normalizeTime(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/.exec(String(value));
  if (!match) throw invalid('Time must use HH:mm');
  return `${match[1]}:${match[2]}`;
}
function shiftValues(existing, body) {
  const values = { ...pickDefined(existing || {}, ['shift_name', 'start_time', 'end_time', 'day', 'merchant_id']), ...pickDefined(body, ['shift_name', 'start_time', 'end_time', 'day', 'merchant_id']) };
  values.start_time = normalizeTime(values.start_time);
  values.end_time = normalizeTime(values.end_time);
  if (values.start_time >= values.end_time) throw invalid('End time must be after start time');
  values.unique_id = [values.shift_name, values.start_time, values.end_time, values.day, values.merchant_id].join('|');
  return values;
}
module.exports = { pickDefined, conflict, invalid, assertDateRange, normalizeTime, shiftValues };
