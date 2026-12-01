const { publicData, publicErrors, publicMessage } = require('../utils/publicResponse');

module.exports = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400) {
      return json({
        status: res.statusCode,
        message: publicMessage(res.statusCode),
        data: [],
        errors: publicErrors(body?.errors),
      });
    }
    return json(publicData(body));
  };
  res.sendSuccess = (data, message, status = 200) => res.status(status).json({
    status,
    message: message || 'Success',
    data: data ?? [],
    errors: [],
  });
  next();
};
