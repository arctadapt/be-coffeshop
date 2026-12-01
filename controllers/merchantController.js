const { merchant, merchant_user } = require('../models');
const { Op } = require('sequelize');
const { dbTransaction } = require('../utils/db');
const { validationResult } = require('express-validator');
const { merchantIds, findOwned } = require('../utils/tenantScope');
const { pickDefined, conflict } = require('../utils/masterData');
const { withMasterImage } = require('../utils/masterImage');
const { lockOwner, lockManagedUser, activePaidLimit } = require('../utils/accountManagement');
const fields = ['merchant_name', 'address', 'phone'];
const errorsFor = req => { const errors = validationResult(req); if (!errors.isEmpty()) throw { status: 422, errors: errors.array() }; };
let self = {};

self.store = async (req, res, next) => {
  try {
    errorsFor(req);
    const result = await withMasterImage(req, null, logo => dbTransaction(async transaction => {
      const owner = await lockOwner(req.user, transaction);
      const ids = merchantIds(owner);
      const allActive = (owner.account.merchants || []).filter(m => !m.deletedAt);
      const limit = activePaidLimit(owner.account.subscribe_exists);
      if (!limit || allActive.length >= limit) throw { status: 403 };
      const created = await merchant.create({ ...pickDefined(req.body, fields), logo, merchant_type: 'Sub' }, { transaction });
      await merchant_user.create({ user_id: owner.id, merchant_id: created.id }, { transaction });
      // Preserve the existing auto-assignment workflow, but only for active staff
      // wholly within the current owner's scope. No platform or foreign accounts.
      const memberships = await merchant_user.findAll({ where: { merchant_id: { [Op.in]: ids } }, attributes: ['user_id'], group: ['user_id'], transaction });
      const staffIds = [...new Set(memberships.map(m => m.user_id))].filter(id => id !== owner.id).sort();
      for (const id of staffIds) {
        let staff;
        try { staff = await lockManagedUser(owner, id, transaction); }
        catch (error) { if (error.status === 404) continue; throw error; }
        await staff.addMerchant(created.id, { transaction });
      }
      return created;
    }));
    return res.sendSuccess(result, 'Merchant created and users assigned successfully', 201);
  } catch (error) { next(error); }
};

self.index = async (req, res, next) => {
  try {
    const data = await merchant.findAll({ where: { id: { [Op.in]: merchantIds(req.user) }, deletedAt: null }, order: [['createdAt', 'DESC'], ['id', 'ASC']] });
    return res.sendSuccess(data.map(m => ({ ...m.toJSON(), isActive: true })), 'Merchant list');
  } catch (error) { next(error); }
};

self.destroy = async (req, res, next) => {
  try {
    const result = await dbTransaction(async transaction => {
      const owner = await lockOwner(req.user, transaction);
      await findOwned(owner, 'merchant', req.params.id, { transaction });
      const current = await merchant.findOne({ where: { id: req.params.id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
      if (!current) throw { status: 404 };
      // Keep the primary store intact; closure of additional branches is a soft delete.
      if (current.merchant_type === 'Main') throw conflict('Main merchant cannot be deleted');
      await current.update({ deletedAt: new Date() }, { transaction });
      return current;
    });
    return res.sendSuccess(result, 'Merchant deleted successfully');
  } catch (error) { next(error); }
};

self.update = async (req, res, next) => {
  try {
    errorsFor(req);
    const previous = await findOwned(req.user, 'merchant', req.params.id);
    const result = await withMasterImage(req, previous.logo, logo => dbTransaction(async transaction => {
      const owner = await lockOwner(req.user, transaction);
      await findOwned(owner, 'merchant', req.params.id, { transaction });
      const current = await merchant.findOne({ where: { id: req.params.id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
      if (!current) throw { status: 404 };
      if (req.file && current.logo !== previous.logo) throw conflict('Merchant logo changed concurrently');
      await current.update({ ...pickDefined(req.body, fields), ...(req.file ? { logo } : {}) }, { transaction });
      return current;
    }));
    return res.sendSuccess(result, 'Merchant updated successfully');
  } catch (error) { next(error); }
};
module.exports = self;
