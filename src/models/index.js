const { DataTypes, Op } = require('sequelize');
const sequelize = require('../config/database');

const User = sequelize.define('User', {
  name: { type: DataTypes.STRING(100), allowNull: false },
  email: { type: DataTypes.STRING(150), allowNull: false, unique: true, validate: { isEmail: true } },
  password: { type: DataTypes.STRING(255), allowNull: false },
  role: { type: DataTypes.ENUM('ANALYST', 'BORROWER'), allowNull: false },
  borrowerId: { type: DataTypes.INTEGER, allowNull: true }
});

const Borrower = sequelize.define('Borrower', {
  borrowerCode: { type: DataTypes.STRING(20), allowNull: false, unique: true },
  fullName: { type: DataTypes.STRING(150), allowNull: false },
  email: { type: DataTypes.STRING(150), allowNull: false, unique: true },
  phone: { type: DataTypes.STRING(30), allowNull: false },
  monthlyIncome: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  employmentType: { type: DataTypes.STRING(50), allowNull: false },
  creditLimit: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  creditUtilization: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
  accountStatus: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE', 'WATCH'), allowNull: false, defaultValue: 'ACTIVE' },
  assignedAnalystId: { type: DataTypes.INTEGER, allowNull: false }
});

const Loan = sequelize.define('Loan', {
  borrowerId: { type: DataTypes.INTEGER, allowNull: false },
  loanNumber: { type: DataTypes.STRING(50), allowNull: false, unique: true },
  loanAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  emiAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  outstandingBalance: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  interestRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
  startDate: { type: DataTypes.DATEONLY, allowNull: false },
  endDate: { type: DataTypes.DATEONLY, allowNull: false },
  nextDueDate: { type: DataTypes.DATEONLY, allowNull: false },
  loanStatus: { type: DataTypes.ENUM('ACTIVE', 'CLOSED', 'OVERDUE'), allowNull: false, defaultValue: 'ACTIVE' }
});

const Payment = sequelize.define('Payment', {
  loanId: { type: DataTypes.INTEGER, allowNull: false },
  dueDate: { type: DataTypes.DATEONLY, allowNull: false },
  paymentDate: { type: DataTypes.DATEONLY, allowNull: true },
  amountDue: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  amountPaid: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
  paymentStatus: { type: DataTypes.ENUM('PAID', 'PARTIAL', 'PENDING', 'FAILED'), allowNull: false },
  daysPastDue: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
});

const Transaction = sequelize.define('Transaction', {
  borrowerId: { type: DataTypes.INTEGER, allowNull: false },
  transactionDate: { type: DataTypes.DATEONLY, allowNull: false },
  transactionType: { type: DataTypes.ENUM('INCOME', 'EXPENSE', 'EMI_DEBIT'), allowNull: false },
  amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  category: { type: DataTypes.STRING(50), allowNull: false },
  status: { type: DataTypes.ENUM('SUCCESS', 'FAILED'), allowNull: false, defaultValue: 'SUCCESS' },
  description: { type: DataTypes.STRING(255), allowNull: true }
});

const RiskAlert = sequelize.define('RiskAlert', {
  borrowerId: { type: DataTypes.INTEGER, allowNull: false },
  loanId: { type: DataTypes.INTEGER, allowNull: true },
  riskScore: { type: DataTypes.INTEGER, allowNull: false },
  riskCategory: { type: DataTypes.ENUM('LOW', 'WATCHLIST', 'HIGH_RISK', 'CRITICAL', 'INSUFFICIENT_DATA'), allowNull: false },
  severity: { type: DataTypes.ENUM('INFO', 'MEDIUM', 'HIGH', 'CRITICAL'), allowNull: false },
  reasons: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  recommendedActions: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  status: { type: DataTypes.ENUM('OPEN', 'IN_PROGRESS', 'RESOLVED'), allowNull: false, defaultValue: 'OPEN' }
});

const RiskHistory = sequelize.define('RiskHistory', {
  borrowerId: { type: DataTypes.INTEGER, allowNull: false },
  riskScore: { type: DataTypes.INTEGER, allowNull: false },
  riskCategory: { type: DataTypes.ENUM('LOW', 'WATCHLIST', 'HIGH_RISK', 'CRITICAL', 'INSUFFICIENT_DATA'), allowNull: false },
  recordedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
});

User.belongsTo(Borrower, { foreignKey: 'borrowerId', as: 'borrower' });
Borrower.hasOne(User, { foreignKey: 'borrowerId', as: 'user' });
Borrower.belongsTo(User, { foreignKey: 'assignedAnalystId', as: 'analyst', constraints: false });
Borrower.hasMany(Loan, { foreignKey: 'borrowerId', as: 'loans' });
Loan.belongsTo(Borrower, { foreignKey: 'borrowerId', as: 'borrower' });
Loan.hasMany(Payment, { foreignKey: 'loanId', as: 'payments' });
Payment.belongsTo(Loan, { foreignKey: 'loanId', as: 'loan' });
Borrower.hasMany(Transaction, { foreignKey: 'borrowerId', as: 'transactions' });
Transaction.belongsTo(Borrower, { foreignKey: 'borrowerId', as: 'borrower' });
Borrower.hasMany(RiskAlert, { foreignKey: 'borrowerId', as: 'riskAlerts' });
RiskAlert.belongsTo(Borrower, { foreignKey: 'borrowerId', as: 'borrower' });
Loan.hasMany(RiskAlert, { foreignKey: 'loanId', as: 'riskAlerts' });
RiskAlert.belongsTo(Loan, { foreignKey: 'loanId', as: 'loan' });
Borrower.hasMany(RiskHistory, { foreignKey: 'borrowerId', as: 'riskHistory' });
RiskHistory.belongsTo(Borrower, { foreignKey: 'borrowerId', as: 'borrower' });

module.exports = { sequelize, Op, User, Borrower, Loan, Payment, Transaction, RiskAlert, RiskHistory };
