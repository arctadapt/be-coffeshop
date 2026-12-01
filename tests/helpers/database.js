const bcryptjs = require('bcryptjs');
const db = require('../../models');
const { generateResetToken } = require('./jwt');
const { hashOtp, hashResetToken } = require('../../utils/resetOtp');

let self = {};

self.clearDatabase = async () => {
  require('../setup/guard').assertTestDatabase();
  await db.sequelize.query('TRUNCATE TABLE request_rate_limits');
  const modelKeys = Object.keys(db).filter(
    (key) => !['sequelize', 'Sequelize'].includes(key)
  );

  for (const modelName of modelKeys) {
    await db[modelName].destroy({
      where: {},
      truncate: true,
      cascade: true,
      restartIdentity: true,
    });
  }
};

self.deleteTableRecord = async (models = []) => {
  require('../setup/guard').assertTestDatabase();
  for (const model of models) {
    await db[model]?.destroy({
      where: {},
      truncate: true,
      cascade: true,
      restartIdentity: true,
    });
  }
};

self.seedRoles = async () => {
  const ROLE_NAME = [
    'Super Admin',
    'Owner',
    'Head Manager',
    'Warehouse Manager',
    'Warehouse Staff',
    'Store Manager',
    'Store Staff',
  ];

  const roleName = ROLE_NAME.map((role) => {
    return { role_name: role };
  });

  await db.role.bulkCreate(roleName);
};

self.seedMerchant = async () => {
  const merchant = await db.merchant.create({
    merchant_name: 'test',
    logo: 'test',
    address: 'test',
    phone: 'test',
    merchant_type: 'Main',
  });
  return merchant;
};

self.seedSubscribe = async () => {
  const subscribe = await db.subscribe.create({
    name: 'test',
    price: 100,
    merchant_limit: 5,
    duration_in_days: 30,
    code_duration: '30 days',
    summary: 'test',
    description: 'test',
    image_path: 'test',
  });
  return subscribe;
};

self.seedShift = async ({ merchant, isToday = false }) => {
  const tomorrow = new Date(Date.now() + 1000 * 60 * 60 * 24);

  let payload = {
    merchant_id: merchant.id,
    shift_name: 'test',
    start_time: '00:00',
    end_time: '23:59',
    day: isToday
      ? new Date().toLocaleString('en-US', { weekday: 'long' })
      : tomorrow.toLocaleString('en-US', { weekday: 'long' }),
  };

  const shift = await db.master_shift.create({
    ...payload,
    unique_id: `${payload.shift_name}|${payload.start_time}|${payload.end_time}|${payload.day}|${payload.merchant_id}`,
  });

  return shift;
};

self.seedUserWithRole = async ({
  rolename,
  merchant,
  subscribe,
  shift,
  isExpired = false,
}) => {
  let payload = {
    userName: rolename.trim().toLowerCase().replace(/\s/g, ''),
    firstName: rolename.trim(),
    lastName: rolename.trim(),
    email: `${rolename.trim().toLowerCase().replace(/\s/g, '')}@example.com`,
    password: 'qwertyuiop',
  };

  const role = await db.role.findOne({ where: { role_name: rolename } });
  const user = await db.user.create({
    ...payload,
    password: await bcryptjs.hash(payload.password, 10),
  });

  await db.role_user.create({
    user_id: user.id,
    role_id: role.id,
  });

  await db.user_detail.create({
    user_id: user.id,
    image_path: 'test',
  });

  if (merchant) {
    await db.merchant_user.create({
      user_id: user.id,
      merchant_id: merchant.id,
    });
  }

  if (merchant && !subscribe) subscribe = await self.seedSubscribe();
  if (subscribe) {
    const currentDate = new Date();
    const endDate = isExpired
      ? currentDate
      : new Date(
          currentDate.getTime() +
            subscribe.duration_in_days * 24 * 60 * 60 * 1000
        );

    const subscribeExist = await db.subscribe_exist.create({
      subscribe_id: subscribe.id,
      start_date: new Date(),
      end_date: endDate,
      order_id: 'test',
      payment_type: 'test',
      transaction_status: 'settlement',
      gross_amount: subscribe.price,
      snap_token: 'test',
    });

    await db.user_subscribe_exist.create({
      user_id: user.id,
      subscribe_exist_id: subscribeExist.id,
    });
  }

  if (shift) {
    await db.shift_schedule.create({
      user_id: user.id,
      shift_id: shift.id,
      unique_join: `${shift.id}|${user.id}`,
    });
  }

  await user.reload({
    include: [
      {
        association: 'roles',
        attributes: ['role_name'],
        through: { attributes: [] },
      },
      {
        association: 'merchants',
        attributes: [
          'id',
          'merchant_name',
          'logo',
          'address',
          'phone',
          'merchant_type',
        ],
        through: { attributes: [] },
      },
      {
        association: 'subscribe_exists',
        through: { attributes: [] },
      },
      {
        association: 'shifts',
        attributes: ['start_time', 'end_time', 'day', 'merchant_id'],
      },
    ],
  });

  return { payload, result: user };
};

self.createUserResetPassword = async ({ user, isExpired = false }) => {
  const currentDate = new Date();

  const expiredAt = new Date(
    isExpired
      ? currentDate.getTime() - 24 * 60 * 60 * 1000
      : currentDate.getTime() + 24 * 60 * 60 * 1000
  );

  const token = generateResetToken(user);

  const userResetPass = await db.user_password_reset.create({
    user_id: user.id,
    otp: hashOtp(token, '123456'),
    reset_token: hashResetToken(token),
    otp_expired_at: expiredAt,
  });

  return { ...userResetPass.toJSON(), reset_token: token };
};

self.seedCategory = async ({ merchant }) => {
  const newCategory = await db.category.create({
    name: 'test',
    image_path: 'test',
    merchant_id: merchant.id,
    unique_id: `${merchant.id}|${'test'}`,
  });

  return newCategory;
};

self.getRole = async (rolename) => {
  const role = await db.role.findOne({ where: { role_name: rolename } });
  return role;
};

module.exports = self;
