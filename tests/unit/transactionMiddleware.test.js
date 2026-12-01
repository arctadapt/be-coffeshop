jest.mock('../../models', () => ({ sequelize: { transaction: jest.fn() } }));

const { sequelize } = require('../../models');
const { transactionMiddleware } = require('../../middleware/trasactionMiddleware');

const buildTransaction = ({ commitError } = {}) => {
  const t = { finished: undefined };
  t.commit = jest.fn(async () => {
    if (commitError) throw commitError;
    t.finished = 'commit';
  });
  t.rollback = jest.fn(async () => {
    t.finished = 'rollback';
  });
  return t;
};

const buildResponse = (statusCode = 200) => {
  const res = {
    statusCode,
    sent: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.sent = { statusCode: this.statusCode, body };
      return this;
    },
    on: jest.fn(),
  };
  return res;
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('TRANSACTION MIDDLEWARE', () => {
  test('should commit before the success response is sent', async () => {
    const t = buildTransaction();
    sequelize.transaction.mockResolvedValue(t);
    const res = buildResponse(200);

    await transactionMiddleware({}, res, jest.fn());
    res.json({ ok: true });
    expect(res.sent).toBe(null);

    await flush();
    expect(t.commit).toHaveBeenCalledTimes(1);
    expect(res.sent.statusCode).toBe(200);
  });

  test('should answer 500 and roll back when commit fails', async () => {
    const t = buildTransaction({ commitError: new Error('commit failed') });
    sequelize.transaction.mockResolvedValue(t);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = buildResponse(200);

    await transactionMiddleware({}, res, jest.fn());
    res.json({ ok: true });
    await flush();

    expect(res.sent.statusCode).toBe(500);
    expect(t.rollback).toHaveBeenCalled();
  });

  test('should roll back instead of committing error responses', async () => {
    const t = buildTransaction();
    sequelize.transaction.mockResolvedValue(t);
    const res = buildResponse(422);

    await transactionMiddleware({}, res, jest.fn());
    res.json({ ok: false });
    await flush();

    expect(t.commit).not.toHaveBeenCalled();
    expect(t.rollback).toHaveBeenCalledTimes(1);
    expect(res.sent.statusCode).toBe(422);
  });
});
