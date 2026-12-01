const { body, param } = require('express-validator');
const { getCurrentDay, checkRangeTime } = require('../utils/date');
const bcryptjs = require('bcryptjs');
const validatePhoto = require('../validation/validateFoto');
const { user, merchant, user_password_reset, subscribe } = require('../models');
const { Op } = require('sequelize');
const { verifyResetToken } = require('../utils/authToken');
const { sessionInclude } = require('../utils/authSession');
const { hashResetToken, verifyOtp } = require('../utils/resetOtp');

const self = {};

const validateResetTokenParam = async (_, { req }) => {
  try {
    req.user = verifyResetToken(req.params.token).data;
  } catch (err) {
    throw new Error('Verification failed!');
  }

  const record = await user_password_reset.findOne({ where: { user_id: req.user.id, reset_token: hashResetToken(req.params.token), otp_expired_at: { [Op.gt]: new Date() } } });
  if (!record) throw new Error('Token was not found or has expired');
  req.resetRecord = record;
  return true;
};
const validateResetOtp = async (val, { req }) => {
  if (!req.resetRecord || !verifyOtp(req.params.token, val, req.resetRecord.otp)) throw new Error('OTP invalid!');
  return true;
};

self.loginValidation = [
  body('userName')
    .notEmpty()
    .withMessage('Username is required')
    .bail()
    .custom(async (val, { req }) => {
      const userByUsername = await user.findOne({
        include: sessionInclude(),
        where: { userName: val, deletedAt: null },
      });
      if (!userByUsername) throw new Error('Invalid username.');
      req.user = userByUsername;

      const userRole = userByUsername.roles[0]?.role_name;
      if (userRole === 'Store Staff') {
        const shiftUser = userByUsername.shifts;
        const isDayShift = shiftUser?.find(
          (shift) =>
            shift.day == getCurrentDay() &&
            checkRangeTime(shift.start_time, shift.end_time)
        );

        if (!isDayShift) {
          throw new Error(
            'You are not allowed to login out of your shift schedules!'
          );
        }
      }

      return true;
    }),
  body('password')
    .notEmpty()
    .withMessage('Password is required')
    .bail()
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long')
    .bail()
    .custom(async (val, { req }) => {
      const isValid =
        req?.user && (await bcryptjs.compare(val, req?.user?.password));
      if (!isValid) throw new Error('Invalid password.');
      return true;
    }),
];

self.registerValidation = [
  // user
  body('firstName').isString().notEmpty().isLength({ max: 50, min: 2 }),
  body('lastName').isString().notEmpty().isLength({ max: 50, min: 2 }),
  body('email')
    .isEmail()
    .notEmpty()
    .custom(async (val) => {
      const userByUsername = await user.findOne({
        where: {
          email: val,
        },
      });
      if (userByUsername) {
        throw new Error('Email has been registerd, please use another email!');
      }
    }),
  body('userName')
    .isString()
    .notEmpty()
    .custom(async (val) => {
      const userByUsername = await user.findOne({
        where: {
          userName: val,
        },
      });
      if (userByUsername) {
        throw new Error(
          'Username has been registerd, please use another username!'
        );
      }
    }),

  body('password')
    .isString()
    .notEmpty()
    .isLength({ min: 6 })
    .custom((val) => {
      if (val?.includes(' ')) {
        throw new Error('Password must not contain spaces');
      }
      return true;
    }),

  body('passwordConfirmation').custom((value, { req }) => {
    if (value !== req.body.password) {
      throw new Error('Password confirmation does not match password');
    }
    return true;
  }),

  // merchant
  body('merchant_name')
    .notEmpty()
    .withMessage('Merchant name is required')
    .bail()
    .isLength({ max: 50, min: 2 })
    .withMessage('Merchant name must be between 2 and 50 characters long')
    .bail()
    .custom(async (val) => {
      const merchantByName = await merchant.findOne({
        where: {
          merchant_name: val,
        },
      });

      if (merchantByName) {
        throw new Error(
          'Merchant name already exists, please use another name!'
        );
      }
    }),
  body('address').isString().notEmpty(),
  body('phone').isString().notEmpty().isLength({ max: 50, min: 2 }),
  body('logo').custom(validatePhoto),

  // Subscription
  body('subscribe_id')
    .notEmpty()
    .withMessage('Subscribe ID is required')
    .bail()
    .isUUID()
    .withMessage('Subscribe ID must be a valid UUID')
    .bail()
    .custom(async (val, { req }) => {
      const findSubscribe = await subscribe.findOne({
        where: {
          id: val, deletedAt: null,
        },
      });
      if (!findSubscribe) throw new Error('Subscribe not found!');
      req.subscribe = findSubscribe;
      return true;
    }),
];

self.forgotPasswordValidation = [
  body('email')
    .notEmpty()
    .withMessage('Email is required')
    .bail()
    .isEmail()
    .withMessage('Invalid email address')
    .bail()
    .custom(async (val, { req }) => {
      const existingEmail = await user.findOne({
        where: { email: val, deletedAt: null },
      });

      req.user = existingEmail;

      return true;
    }),
];

self.verifyOtpValidation = [
  param('token')
    .notEmpty()
    .withMessage('Token is required')
    .bail()
    .custom(validateResetTokenParam),
  body('otp')
    .isLength({ min: 6, max: 6 })
    .withMessage('OTP must be 6 digits')
    .bail()
    .custom(validateResetOtp),
];

self.resetPasswordValidation = [
  param('token')
    .notEmpty()
    .withMessage('Token is required')
    .bail()
    .custom(validateResetTokenParam),
  body('otp')
    .isLength({ min: 6, max: 6 })
    .withMessage('OTP must be 6 digits')
    .bail()
    .custom(validateResetOtp),
  body('newPassword')
    .isString()
    .notEmpty()
    .isLength({ min: 6 })
    .custom((val) => {
      if (val?.includes(' ')) {
        throw new Error('Password must not contain spaces');
      }
      return true;
    }),
  body('passwordConfirmation').custom((value, { req }) => {
    if (value !== req.body.newPassword) {
      throw new Error('Password confirmation does not match password');
    }
    return true;
  }),
];

self.updateSelectionSubscribeValidation = [
  body('subscribe_id').isUUID().withMessage('Subscribe ID must be a valid UUID'),
];

module.exports = self;
