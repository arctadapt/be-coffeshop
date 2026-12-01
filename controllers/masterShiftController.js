const { master_shift, shift_schedule } = require('../models');
const { Op } = require('sequelize');
const { findOwned, findManagedUser, denied } = require('../utils/tenantScope');
const { assertUnique } = require('../utils/masterDataQuery');
const { shiftValues, invalid } = require('../utils/masterData');

const self = {};
async function assignment(req, existing) {
  const { user_id, shift_id } = req.body;
  const shift = await findOwned(req.user, 'master_shift', shift_id);
  if (existing) {
    const previous = await findOwned(req.user, 'master_shift', existing.shift_id);
    if (shift.merchant_id !== previous.merchant_id) throw denied();
    await findManagedUser(req.user, existing.user_id);
  }
  const employee = await findManagedUser(req.user, user_id, { merchantId: shift.merchant_id });
  if (!employee.roles.some(role => role.role_name === 'Store Staff')) throw invalid('Employee must be Store Staff');
  const unique_join = `${shift_id}|${user_id}`;
  await assertUnique(shift_schedule, { unique_join }, existing?.id);
  return { user_id, shift_id, unique_join };
}
self.assignShiftUpdate = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'shift_schedule', req.params.id);
    await data.update(await assignment(req, data));
    return res.sendSuccess(data, 'Shift Update assign successfully');
  } catch (error) { next(error); }
};
self.assignShift = async (req, res, next) => {
  try {
    const data = await shift_schedule.create(await assignment(req));
    return res.sendSuccess(data, 'Shift assigned successfully');
  } catch (error) { next(error); }
};
self.getAll = async (req, res, next) => {
  try {
    const shifts = await master_shift.findAll({
      attributes: ['id', 'day', 'shift_name', 'start_time', 'end_time'],
      include: [
        { association: 'merchant', attributes: ['id', 'merchant_name'] },
        { association: 'employee', attributes: ['firstName', 'lastName', 'userName'], where: { deletedAt: null }, required: false, through: { attributes: [] } },
      ],
      where: { deletedAt: null, merchant_id: { [Op.in]: req.user.merchant.map(m => m.id) } },
      order: [['createdAt', 'DESC']],
    });
    return res.sendSuccess(shifts, 'Shifts fetched successfully');
  } catch (error) { next(error); }
};
self.create = async (req, res, next) => {
  try {
    const values = shiftValues(null, req.body);
    await assertUnique(master_shift, { unique_id: values.unique_id });
    const data = await master_shift.create(values);
    return res.sendSuccess(data, 'Shift created successfully');
  } catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'master_shift', req.params.id);
    const values = shiftValues(data, req.body);
    if (values.merchant_id !== data.merchant_id) throw denied();
    await assertUnique(master_shift, { unique_id: values.unique_id }, data.id);
    await data.update(values);
    return res.sendSuccess(data, 'Shift updated successfully');
  } catch (error) { next(error); }
};
self.getById = async (req, res, next) => {
  try { return res.sendSuccess(await findOwned(req.user, 'master_shift', req.params.id), 'Shift fetched successfully'); }
  catch (error) { next(error); }
};
self.destroy = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'master_shift', req.params.id);
    await data.update({ deletedAt: new Date() });
    return res.sendSuccess(data, 'Shift deleted successfully');
  } catch (error) { next(error); }
};
module.exports = self;
