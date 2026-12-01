const crypto = require('crypto');
const { isValidSignature } = require('../../utils/midtrans');

describe('MIDTRANS SIGNATURE', () => {
  const originalServerKey = process.env.MIDTRANS_SERVER_KEY;

  const sign = ({ order_id, status_code, gross_amount }) =>
    crypto
      .createHash('sha512')
      .update(
        `${order_id}${status_code}${gross_amount}${process.env.MIDTRANS_SERVER_KEY}`
      )
      .digest('hex');

  const notification = {
    order_id: 'JD-20261201',
    status_code: '200',
    gross_amount: '150000.00',
  };

  beforeAll(() => {
    process.env.MIDTRANS_SERVER_KEY = 'test-server-key';
  });

  afterAll(() => {
    process.env.MIDTRANS_SERVER_KEY = originalServerKey;
  });

  test('should accept a correctly signed notification', () => {
    expect(
      isValidSignature({ ...notification, signature_key: sign(notification) })
    ).toBe(true);
  });

  test('should reject a missing signature', () => {
    expect(isValidSignature(notification)).toBe(false);
  });

  test('should reject a forged signature', () => {
    expect(
      isValidSignature({ ...notification, signature_key: 'forged' })
    ).toBe(false);
  });

  test('should reject a notification whose amount was tampered with', () => {
    const signature_key = sign(notification);

    expect(
      isValidSignature({
        ...notification,
        gross_amount: '1.00',
        signature_key,
      })
    ).toBe(false);
  });
});
