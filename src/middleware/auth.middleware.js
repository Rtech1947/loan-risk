const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User } = require('../models');
const { failure } = require('../utils/response');

async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return failure(res, 'Authentication required', 401);
    const decoded = jwt.verify(token, env.jwt.secret);
    const user = await User.findByPk(decoded.sub);
    if (!user) return failure(res, 'Authentication required', 401);
    req.user = user;
    next();
  } catch (error) {
    return failure(res, 'Invalid or expired token', 401);
  }
}
function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return failure(res, 'Forbidden', 403);
    next();
  };
}
module.exports = { authenticate, authorize };
