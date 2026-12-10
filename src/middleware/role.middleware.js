const { Borrower } = require('../models');
const { failure } = require('../utils/response');

async function canAccessBorrower(req, res, next) {
  const borrowerId = Number(req.params.borrowerId || req.params.id);
  if (!Number.isInteger(borrowerId)) return failure(res, 'Valid borrower ID is required', 400);
  const borrower = await Borrower.findByPk(borrowerId);
  if (!borrower) return failure(res, 'Borrower not found', 404);
  if (req.user.role === 'BORROWER' && req.user.borrowerId !== borrowerId) {
    return failure(res, 'Forbidden', 403);
  }
  if (req.user.role === 'ANALYST' && borrower.assignedAnalystId !== req.user.id) {
    return failure(res, 'Forbidden', 403);
  }
  req.borrower = borrower;
  next();
}
module.exports = { canAccessBorrower };
