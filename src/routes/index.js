const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, param, query } = require('express-validator');
const env = require('../config/env');
const {
  sequelize, Op, User, Borrower, Loan, Payment, Transaction, RiskAlert, RiskHistory
} = require('../models');
const { authenticate, authorize } = require('../middleware/auth.middleware');
const { canAccessBorrower } = require('../middleware/role.middleware');
const validate = require('../middleware/validate.middleware');
const { success, failure } = require('../utils/response');
const { calculateAndStore, calculateRisk } = require('../services/riskEngine.service');
const { explainRisk, chatWithBorrowerData } = require('../services/aiExplanation.service');

const router = express.Router();

function pagination(req) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  return { page, limit, offset: (page - 1) * limit };
}

router.post('/auth/login',
  body('email').isEmail().normalizeEmail(),
  body('password').isString().isLength({ min: 6 }),
  validate,
  async (req, res, next) => {
    try {
      const user = await User.findOne({ where: { email: req.body.email } });
      if (!user || !(await bcrypt.compare(req.body.password, user.password))) {
        return failure(res, 'Invalid credentials', 401);
      }
      const token = jwt.sign({ sub: user.id, role: user.role }, env.jwt.secret, { expiresIn: env.jwt.expiresIn });
      return success(res, {
        token,
        user: { id: user.id, name: user.name, email: user.email, role: user.role, borrowerId: user.borrowerId }
      });
    } catch (error) { next(error); }
  }
);

router.get('/auth/me', authenticate, (req, res) => success(res, {
  id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role, borrowerId: req.user.borrowerId
}));

router.get('/dashboard/summary', authenticate, async (req, res, next) => {
  try {
    const whereBorrower = req.user.role === 'ANALYST'
      ? { assignedAnalystId: req.user.id }
      : { id: req.user.borrowerId };
    const borrowers = await Borrower.findAll({ where: whereBorrower, attributes: ['id'] });
    const ids = borrowers.map(b => b.id);
    const alertsWhere = ids.length ? { borrowerId: { [Op.in]: ids } } : { borrowerId: -1 };
    const [borrowerCount, openAlerts, highRiskAlerts] = await Promise.all([
      ids.length,
      RiskAlert.count({ where: { ...alertsWhere, status: 'OPEN' } }),
      RiskAlert.count({ where: { ...alertsWhere, riskCategory: { [Op.in]: ['HIGH_RISK', 'CRITICAL'] } } })
    ]);
    return success(res, { borrowerCount, openAlerts, highRiskAlerts });
  } catch (error) { next(error); }
});

router.get('/dashboard/risk-distribution', authenticate, async (req, res, next) => {
  try {
    const whereBorrower = req.user.role === 'ANALYST' ? { assignedAnalystId: req.user.id } : { id: req.user.borrowerId };
    const borrowers = await Borrower.findAll({ where: whereBorrower, attributes: ['id'] });
    const ids = borrowers.map(b => b.id);
    if (!ids.length) return success(res, []);
    const latestSubquery = await RiskAlert.findAll({
      attributes: ['riskCategory', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      where: { borrowerId: { [Op.in]: ids } },
      group: ['riskCategory'],
      raw: true
    });
    return success(res, latestSubquery);
  } catch (error) { next(error); }
});

router.get('/dashboard/recent-alerts', authenticate, async (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req);
    const whereBorrower = req.user.role === 'ANALYST' ? { assignedAnalystId: req.user.id } : { id: req.user.borrowerId };
    const borrowers = await Borrower.findAll({ where: whereBorrower, attributes: ['id'] });
    const ids = borrowers.map(b => b.id);
    const where = ids.length ? { borrowerId: { [Op.in]: ids } } : { borrowerId: -1 };
    const { rows, count } = await RiskAlert.findAndCountAll({
      where, include: [{ model: Borrower, as: 'borrower', attributes: ['id', 'fullName', 'borrowerCode'] }],
      order: [['createdAt', 'DESC']], limit, offset
    });
    return success(res, rows, 200, { page, limit, total: count });
  } catch (error) { next(error); }
});

router.get('/borrowers', authenticate, authorize('ANALYST'), async (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req);
    const search = String(req.query.search || '').trim();
    const where = { assignedAnalystId: req.user.id };
    if (search) where[Op.or] = [{ fullName: { [Op.like]: `%${search}%` } }, { borrowerCode: { [Op.like]: `%${search}%` } }];
    if (req.query.accountStatus) where.accountStatus = req.query.accountStatus;
    const { rows, count } = await Borrower.findAndCountAll({ where, limit, offset, order: [[req.query.sort || 'createdAt', req.query.order === 'asc' ? 'ASC' : 'DESC']] });
    return success(res, rows, 200, { page, limit, total: count });
  } catch (error) { next(error); }
});

router.get('/borrowers/:id', authenticate, param('id').isInt(), validate, canAccessBorrower, async (req, res) => {
  const borrower = await Borrower.findByPk(req.borrower.id, { attributes: { exclude: [] }, include: [{ model: User, as: 'analyst', attributes: ['id', 'name', 'email'] }] });
  return success(res, borrower);
});

router.get('/borrowers/:id/overview', authenticate, param('id').isInt(), validate, canAccessBorrower, async (req, res, next) => {
  try {
    const [loans, latestRisk, alerts] = await Promise.all([
      Loan.findAll({ where: { borrowerId: req.borrower.id } }),
      RiskHistory.findOne({ where: { borrowerId: req.borrower.id }, order: [['recordedAt', 'DESC']] }),
      RiskAlert.findAll({ where: { borrowerId: req.borrower.id }, order: [['createdAt', 'DESC']], limit: 10 })
    ]);
    return success(res, { borrower: req.borrower, loans, latestRisk, alerts });
  } catch (error) { next(error); }
});

router.get('/loans', authenticate, async (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req);
    let where = {};
    if (req.user.role === 'BORROWER') where.borrowerId = req.user.borrowerId;
    if (req.user.role === 'ANALYST') {
      const borrowers = await Borrower.findAll({ where: { assignedAnalystId: req.user.id }, attributes: ['id'] });
      where.borrowerId = { [Op.in]: borrowers.map(b => b.id) };
    }
    if (req.query.loanStatus) where.loanStatus = req.query.loanStatus;
    const { rows, count } = await Loan.findAndCountAll({ where, limit, offset, order: [['createdAt', 'DESC']] });
    return success(res, rows, 200, { page, limit, total: count });
  } catch (error) { next(error); }
});

router.get('/loans/:id', authenticate, param('id').isInt(), validate, async (req, res, next) => {
  try {
    const loan = await Loan.findByPk(req.params.id, { include: [{ model: Borrower, as: 'borrower', attributes: ['id', 'fullName', 'assignedAnalystId'] }] });
    if (!loan) return failure(res, 'Loan not found', 404);
    if (req.user.role === 'BORROWER' && loan.borrowerId !== req.user.borrowerId) return failure(res, 'Forbidden', 403);
    if (req.user.role === 'ANALYST' && loan.borrower.assignedAnalystId !== req.user.id) return failure(res, 'Forbidden', 403);
    return success(res, loan);
  } catch (error) { next(error); }
});

router.get('/payments', authenticate, authorize('ANALYST'), async (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req);
    const borrowers = await Borrower.findAll({ where: { assignedAnalystId: req.user.id }, attributes: ['id'] });
    const loans = await Loan.findAll({ where: { borrowerId: { [Op.in]: borrowers.map(b => b.id) } }, attributes: ['id'] });
    const where = loans.length ? { loanId: { [Op.in]: loans.map(l => l.id) } } : { loanId: -1 };
    if (req.query.paymentStatus) where.paymentStatus = req.query.paymentStatus;
    const { rows, count } = await Payment.findAndCountAll({ where, limit, offset, order: [['dueDate', 'DESC']] });
    return success(res, rows, 200, { page, limit, total: count });
  } catch (error) { next(error); }
});

router.get('/payments/borrower/:borrowerId', authenticate, param('borrowerId').isInt(), validate, canAccessBorrower,
  async (req, res, next) => {
    try {
      const { page, limit, offset } = pagination(req);
      const loans = await Loan.findAll({ where: { borrowerId: req.borrower.id }, attributes: ['id'] });
      const where = loans.length ? { loanId: { [Op.in]: loans.map(l => l.id) } } : { loanId: -1 };
      if (req.query.paymentStatus) where.paymentStatus = req.query.paymentStatus;
      const { rows, count } = await Payment.findAndCountAll({ where, limit, offset, order: [['dueDate', 'DESC']] });
      return success(res, rows, 200, { page, limit, total: count });
    } catch (error) { next(error); }
  }
);

router.get('/transactions/borrower/:borrowerId', authenticate, param('borrowerId').isInt(), validate, canAccessBorrower,
  async (req, res, next) => {
    try {
      const { page, limit, offset } = pagination(req);
      const where = { borrowerId: req.borrower.id };
      if (req.query.transactionType) where.transactionType = req.query.transactionType;
      if (req.query.status) where.status = req.query.status;
      const { rows, count } = await Transaction.findAndCountAll({ where, limit, offset, order: [['transactionDate', 'DESC']] });
      return success(res, rows, 200, { page, limit, total: count });
    } catch (error) { next(error); }
  }
);

router.post('/risk/calculate/:borrowerId', authenticate, authorize('ANALYST'), param('borrowerId').isInt(), validate, canAccessBorrower,
  async (req, res, next) => {
    try {
      const result = await calculateAndStore(req.borrower.id);
      return success(res, result);
    } catch (error) { next(error); }
  }
);

router.get('/risk/borrower/:borrowerId', authenticate, param('borrowerId').isInt(), validate, canAccessBorrower,
  async (req, res, next) => {
    try {
      const latest = await RiskHistory.findOne({ where: { borrowerId: req.borrower.id }, order: [['recordedAt', 'DESC']] });
      if (!latest) {
        const calculated = await calculateAndStore(req.borrower.id);
        return success(res, calculated);
      }
      const alert = await RiskAlert.findOne({ where: { borrowerId: req.borrower.id }, order: [['createdAt', 'DESC']] });
      return success(res, {
        borrowerId: req.borrower.id,
        riskScore: latest.riskScore,
        riskCategory: latest.riskCategory,
        confidence: 'MEDIUM',
        predictionWindowDays: 30,
        signals: alert?.reasons || [],
        recommendedActions: alert?.recommendedActions || [],
        dataLimitations: []
      });
    } catch (error) { next(error); }
  }
);

router.get('/risk/history/:borrowerId', authenticate, param('borrowerId').isInt(), validate, canAccessBorrower,
  async (req, res, next) => {
    try {
      const { page, limit, offset } = pagination(req);
      const { rows, count } = await RiskHistory.findAndCountAll({
        where: { borrowerId: req.borrower.id }, limit, offset, order: [['recordedAt', 'DESC']]
      });
      return success(res, rows, 200, { page, limit, total: count });
    } catch (error) { next(error); }
  }
);

router.get('/alerts', authenticate, async (req, res, next) => {
  try {
    const { page, limit, offset } = pagination(req);
    let where = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.riskCategory) where.riskCategory = req.query.riskCategory;
    if (req.user.role === 'BORROWER') where.borrowerId = req.user.borrowerId;
    if (req.user.role === 'ANALYST') {
      const borrowers = await Borrower.findAll({ where: { assignedAnalystId: req.user.id }, attributes: ['id'] });
      where.borrowerId = { [Op.in]: borrowers.map(b => b.id) };
    }
    const { rows, count } = await RiskAlert.findAndCountAll({
      where, include: [{ model: Borrower, as: 'borrower', attributes: ['id', 'fullName', 'borrowerCode'] }],
      limit, offset, order: [['createdAt', 'DESC']]
    });
    return success(res, rows, 200, { page, limit, total: count });
  } catch (error) { next(error); }
});

router.get('/alerts/:id', authenticate, param('id').isInt(), validate, async (req, res, next) => {
  try {
    const alert = await RiskAlert.findByPk(req.params.id, { include: [{ model: Borrower, as: 'borrower', attributes: ['id', 'fullName', 'borrowerCode', 'assignedAnalystId'] }] });
    if (!alert) return failure(res, 'Alert not found', 404);
    if (req.user.role === 'BORROWER' && alert.borrowerId !== req.user.borrowerId) return failure(res, 'Forbidden', 403);
    if (req.user.role === 'ANALYST' && alert.borrower.assignedAnalystId !== req.user.id) return failure(res, 'Forbidden', 403);
    return success(res, alert);
  } catch (error) { next(error); }
});

router.patch('/alerts/:id/status', authenticate, authorize('ANALYST'),
  param('id').isInt(),
  body('status').isIn(['OPEN', 'IN_PROGRESS', 'RESOLVED']),
  validate,
  async (req, res, next) => {
    try {
      const alert = await RiskAlert.findByPk(req.params.id, { include: [{ model: Borrower, as: 'borrower', attributes: ['assignedAnalystId'] }] });
      if (!alert) return failure(res, 'Alert not found', 404);
      if (alert.borrower.assignedAnalystId !== req.user.id) return failure(res, 'Forbidden', 403);
      alert.status = req.body.status;
      await alert.save();
      return success(res, alert);
    } catch (error) { next(error); }
  }
);

router.post('/ai/explain/:borrowerId', authenticate, param('borrowerId').isInt(), validate, canAccessBorrower,
  async (req, res, next) => {
    try {
      const result = await calculateAndStore(req.borrower.id);
      const explanation = await explainRisk(result);
      return success(res, explanation);
    } catch (error) { next(error); }
  }
);

router.post('/ai/chat', authenticate, authorize('ANALYST'),
  body('borrowerId').isInt(),
  body('question').isString().isLength({ min: 3, max: 2000 }).trim(),
  validate,
  async (req, res, next) => {
    try {
      const borrower = await Borrower.findByPk(req.body.borrowerId);
      if (!borrower) return failure(res, 'Borrower not found', 404);
      if (borrower.assignedAnalystId !== req.user.id) return failure(res, 'Forbidden', 403);
      const loans = await Loan.findAll({ where: { borrowerId: borrower.id }, limit: 5 });
      const loanIds = loans.map(l => l.id);
      const payments = loanIds.length ? await Payment.findAll({ where: { loanId: { [Op.in]: loanIds } }, order: [['dueDate', 'DESC']], limit: 12 }) : [];
      const transactions = await Transaction.findAll({ where: { borrowerId: borrower.id }, order: [['transactionDate', 'DESC']], limit: 100 });
      const risk = calculateRisk({ borrower: borrower.toJSON(), payments: payments.map(p => p.toJSON()), transactions: transactions.map(t => t.toJSON()) });
      const answer = await chatWithBorrowerData({
        question: req.body.question,
        borrower: { id: borrower.id, borrowerCode: borrower.borrowerCode, fullName: borrower.fullName, employmentType: borrower.employmentType, monthlyIncome: borrower.monthlyIncome, creditUtilization: borrower.creditUtilization },
        loans: loans.map(l => l.toJSON()),
        payments: payments.map(p => p.toJSON()),
        transactions: transactions.map(t => t.toJSON()),
        risk
      });
      return success(res, answer);
    } catch (error) { next(error); }
  }
);

module.exports = router;
