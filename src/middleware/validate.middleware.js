const { validationResult } = require('express-validator');
const { failure } = require('../utils/response');

function validate(req, res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) return failure(res, 'Validation failed', 400, result.array());
  next();
}
module.exports = validate;
