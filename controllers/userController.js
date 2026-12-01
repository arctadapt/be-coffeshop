const bcrypt = require('bcryptjs');
const { user, role, user_subscribe_exist, user_detail, role_user } = require('../models');
const { dbTransaction } = require('../utils/db');
const { Op } = require('sequelize');
const { validationResult } = require('express-validator');
const { merchantIds, findManagedUser, findOwned, staffRoles } = require('../utils/tenantScope');
const { pickDefined } = require('../utils/masterData');
const { withMasterImage } = require('../utils/masterImage');
const { userAttributes, staffRoleInclude, merchantInclude, pagination, lockOwner, lockManagedUser, requireStaffRole, staffView, revokeUserSessions } = require('../utils/accountManagement');

const profileFields = ['firstName', 'lastName', 'email', 'userName'];
const errorsFor = req => { const errors = validationResult(req); if (!errors.isEmpty()) throw { status: 422, errors: errors.array() }; };
let self = {};

self.rolesList = async (_, res, next) => {
  try {
    const roles = await role.findAll({ where: { role_name: { [Op.in]: staffRoles } }, order: [['role_name', 'ASC']] });
    return res.sendSuccess(roles, 'Get all roles successfully');
  } catch (error) { next(error); }
};

self.store = async (req, res, next) => {
  try {
    errorsFor(req);
    const password = await bcrypt.hash(req.body.password, 10);
    const result = await withMasterImage(req, null, image_path => dbTransaction(async transaction => {
      const owner = await lockOwner(req.user, transaction);
      const ids = merchantIds(owner);
      const staffRole = await requireStaffRole(req.body.roleId, transaction);
      const newUser = await user.create({ ...pickDefined(req.body, profileFields), password }, { transaction });
      await newUser.addMerchants(ids, { transaction });
      const plans = owner.account.subscribe_exists || [];
      if (plans.length) await user_subscribe_exist.bulkCreate(plans.map(plan => ({ subscribe_exist_id: plan.id, user_id: newUser.id })), { transaction });
      await newUser.addRole(staffRole.id, { transaction });
      await newUser.createDetails({ image_path }, { transaction });
      return staffView(newUser.id, ids, transaction, { shifts: true });
    }));
    return res.sendSuccess(result, 'User created successfully', 201);
  } catch (error) { next(error); }
};

self.index = async (req, res, next) => {
  try {
    const ids = merchantIds(req.user);
    const userData = await user.findAll({
      where: { deletedAt: null }, attributes: userAttributes,
      include: [staffRoleInclude(), merchantInclude(ids)],
      ...pagination(req.query), order: [['userName', 'ASC'], ['id', 'ASC']],
    });
    // The scoped join matches staff roles. Check the full role set in a single
    // batch so legacy mixed-role accounts are not exposed by a filtered join.
    const roleRows = userData.length ? await user.findAll({
      where: { id: { [Op.in]: userData.map(row => row.id) }, deletedAt: null }, attributes: ['id'],
      include: [{ association: 'roles', attributes: ['role_name'], through: { attributes: [] } }],
    }) : [];
    const eligible = new Set(roleRows.filter(row => row.roles?.length === 1 && staffRoles.includes(row.roles[0].role_name)).map(row => row.id));
    return res.sendSuccess(userData.filter(row => eligible.has(row.id)), 'Get all users successfully');
  } catch (error) { next(error); }
};

self.show = async (req, res, next) => {
  try {
    await findManagedUser(req.user, req.params.id);
    const data = await staffView(req.params.id, merchantIds(req.user), undefined, { details: true });
    if (!data) throw { status: 404 };
    return res.sendSuccess(data, 'Get user successfully');
  } catch (error) { next(error); }
};

self.update = async (req, res, next) => {
  try {
    errorsFor(req);
    const target = await findManagedUser(req.user, req.params.id);
    const detail = req.file ? await user_detail.findOne({ where: { user_id: target.id } }) : null;
    const password = req.body.password === undefined ? undefined : await bcrypt.hash(req.body.password, 10);
    const result = await withMasterImage(req, detail?.image_path, image_path => dbTransaction(async transaction => {
      const owner = await lockOwner(req.user, transaction);
      const current = await lockManagedUser(owner, req.params.id, transaction);
      const values = pickDefined(req.body, profileFields);
      if (password !== undefined) values.password = password;
      const staffRole = req.body.roleId === undefined ? null : await requireStaffRole(req.body.roleId, transaction);
      await current.update(values, { transaction });
      if (req.file) {
        const stored = await user_detail.findOne({ where: { user_id: current.id }, transaction });
        // Do not overwrite a concurrent image change with a stale file reference.
        if ((stored?.image_path ?? null) !== (detail?.image_path ?? null)) throw { status: 409 };
        if (stored) await stored.update({ image_path }, { transaction });
        else await current.createDetails({ image_path }, { transaction });
      }
      if (staffRole) await current.setRoles([staffRole.id], { transaction });
      if (password !== undefined || staffRole) await revokeUserSessions(current.id, transaction);
      return staffView(current.id, merchantIds(owner), transaction);
    }));
    return res.sendSuccess(result, 'User updated successfully');
  } catch (error) { next(error); }
};

self.destroy = async (req, res, next) => {
  try {
    const result = await dbTransaction(async transaction => {
      const owner = await lockOwner(req.user, transaction);
      const current = await lockManagedUser(owner, req.params.id, transaction);
      const data = pickDefined(current, userAttributes);
      await current.update({ deletedAt: new Date() }, { transaction });
      await revokeUserSessions(current.id, transaction);
      return data;
    });
    return res.sendSuccess(result, 'User deleted successfully');
  } catch (error) { next(error); }
};

self.assignMerchant = async (req, res, next) => {
  try {
    errorsFor(req);
    const result = await dbTransaction(async transaction => {
      const owner = await lockOwner(req.user, transaction);
      const current = await lockManagedUser(owner, req.body.userId, transaction);
      const target = await findOwned(owner, 'merchant', req.body.merchantId, { transaction });
      if (!current.merchants.some(m => m.id === target.id)) await current.addMerchant(target.id, { transaction });
      return staffView(current.id, merchantIds(owner), transaction);
    });
    return res.sendSuccess(result, 'Merchant assigned successfully');
  } catch (error) { next(error); }
};

self.createUserAdmin = async (req, res, next) => {
  try {
    errorsFor(req);
    const password = await bcrypt.hash(req.body.password, 10);
    const data = await dbTransaction(async transaction => {
      const adminRole = await role.findOne({ where: { role_name: 'Admin' }, transaction });
      if (!adminRole) throw new Error('Admin role is not configured');
      const created = await user.create({ ...pickDefined(req.body, profileFields), password }, { transaction });
      await role_user.create({ user_id: created.id, role_id: adminRole.id }, { transaction });
      return pickDefined(created, userAttributes);
    });
    return res.sendSuccess(data, 'User created successfully', 201);
  } catch (error) { next(error); }
};
module.exports = self;
