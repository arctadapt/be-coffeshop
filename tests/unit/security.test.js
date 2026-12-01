const { generateOTP } = require('../../utils/generateOtp');
const { redactSensitive, REDACTED } = require('../../utils/redact');
const { validateEnv } = require('../../utils/validateEnv');

describe('OTP GENERATOR', () => {
  test('should generate a numeric OTP with the requested length', () => {
    expect(generateOTP()).toMatch(/^\d{6}$/);
    expect(generateOTP(8)).toMatch(/^\d{8}$/);
  });

  test('should not generate the same OTP every time', () => {
    const values = new Set(Array.from({ length: 20 }, () => generateOTP()));
    expect(values.size).toBeGreaterThan(1);
  });
});

describe('REQUEST LOG REDACTION', () => {
  test('should redact sensitive fields, including nested ones', () => {
    const result = redactSensitive({
      userName: 'john',
      password: 'secret',
      nested: { otp: '123456', items: [{ newPassword: 'x', qty: 2 }] },
    });

    expect(result).toEqual({
      userName: 'john',
      password: REDACTED,
      nested: { otp: REDACTED, items: [{ newPassword: REDACTED, qty: 2 }] },
    });
  });

  test('should not mutate the original object', () => {
    const body = { password: 'secret' };
    redactSensitive(body);
    expect(body.password).toBe('secret');
  });

  test('should handle empty and primitive values', () => {
    expect(redactSensitive(undefined)).toBe(undefined);
    expect(redactSensitive(null)).toBe(null);
    expect(redactSensitive('text')).toBe('text');
  });
});

describe('ENVIRONMENT VALIDATION', () => {
  const baseEnv = {
    NODE_ENV: 'development',
    DB_USER: 'u',
    DB_PASS: 'p',
    DB_NAME: 'n',
    DB_HOST: 'h',
    DB_PORT: '5432',
    JWT_SECRET: 'access-secret',
    JWT_REFRESH_SECRET: 'refresh-secret',
  };

  test('should accept a complete development environment', () => {
    expect(validateEnv(baseEnv)).toBe(true);
  });

  test('should list missing variables', () => {
    expect(() => validateEnv({ ...baseEnv, DB_HOST: '' })).toThrow(
      'DB_HOST is required'
    );
  });

  test('should reject placeholder and identical JWT secrets', () => {
    expect(() =>
      validateEnv({ ...baseEnv, JWT_SECRET: 'fill_with_jwt_secret' })
    ).toThrow('placeholder');
    expect(() =>
      validateEnv({ ...baseEnv, JWT_REFRESH_SECRET: 'access-secret' })
    ).toThrow('must be different');
  });

  test('should require strong secrets and mail/payment keys in production', () => {
    expect(() => validateEnv({ ...baseEnv, NODE_ENV: 'production' })).toThrow(
      'MIDTRANS_SERVER_KEY is required'
    );
    expect(() => validateEnv({ ...baseEnv, NODE_ENV: 'production' })).toThrow(
      'at least 32 characters'
    );
  });
});
