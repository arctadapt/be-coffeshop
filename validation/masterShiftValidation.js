const { field, text, uuid } = require('./masterDataValidation');
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const time = (name, optional) => field(name, optional).matches(/^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/);
const shiftFields = optional => [text('shift_name', optional, 50, 2), time('start_time', optional), time('end_time', optional), field('day', optional).isIn(days), uuid('merchant_id', optional)];
const assignmentFields = () => [uuid('shift_id'), uuid('user_id')];
module.exports = { masterShiftCreateValidation: shiftFields(false), updateShiftValidation: shiftFields(true), userShiftValidation: assignmentFields(), userShiftUpdateValidation: assignmentFields() };
