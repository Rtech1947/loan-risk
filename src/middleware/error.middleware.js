const { failure } = require('../utils/response');

function notFound(req, res) {
  return failure(res, 'Route not found', 404);
}
function errorHandler(error, req, res, next) {
  if (error.name === 'SequelizeValidationError' || error.name === 'SequelizeUniqueConstraintError') {
    const details = error.errors?.map(item => ({ field: item.path, message: item.message }));
    return failure(res, 'Validation failed', 400, details);
  }
  console.error('Unhandled application error:', error.message);
  return failure(res, 'Internal server error', 500);
}
module.exports = { notFound, errorHandler };
