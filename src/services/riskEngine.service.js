const { Op, Borrower, Loan, Payment, Transaction, RiskAlert, RiskHistory } = require('../models');

function classifyScore(score) {
  if (score >= 75) return 'CRITICAL';
  if (score >= 50) return 'HIGH_RISK';
  if (score >= 25) return 'WATCHLIST';
  return 'LOW';
}

function severityForCategory(category) {
  if (category === 'CRITICAL') return 'CRITICAL';
  if (category === 'HIGH_RISK') return 'HIGH';
  if (category === 'WATCHLIST') return 'MEDIUM';
  return 'INFO';
}

function recommendations(category) {
  switch (category) {
    case 'CRITICAL':
      return ['Immediate manual analyst review', 'Evaluate restructuring options', 'Escalate to the collections team'];
    case 'HIGH_RISK':
      return ['Proactive phone call', 'Offer payment plan', 'Review borrower cash flow'];
    case 'WATCHLIST':
      return ['Send soft EMI reminder', 'Monitor cash-flow behavior', 'Review upcoming EMI'];
    default:
      return ['Continue regular monitoring', 'Send standard payment reminder'];
  }
}

function calculateRisk({ borrower, payments = [], transactions = [] }) {
  const signals = [];
  let score = 0;
  const missing = [];

  if (!payments.length) {
    missing.push('Payment history');
  } else {
    const delayed = payments.filter(p => Number(p.daysPastDue) > 0 || p.paymentStatus === 'FAILED').length;
    let points = 0;
    let description = 'No recent payment delays';
    if (delayed >= 3) { points = 25; description = `${delayed} delayed or failed payments detected`; }
    else if (delayed === 2) { points = 15; description = 'Two delayed payments detected'; }
    else if (delayed === 1) { points = 10; description = 'One delayed payment detected'; }
    score += points;
    signals.push({ name: 'Payment Delays', points, description });
  }

  const failedPaymentMonths = new Set(payments
    .filter(p => p.paymentStatus === 'FAILED' || Number(p.daysPastDue) > 0)
    .map(p => p.dueDate ? String(p.dueDate).slice(0, 7) : null)
    .filter(Boolean));
  const failedDebits = transactions.filter(t =>
    t.transactionType === 'EMI_DEBIT' &&
    t.status === 'FAILED' &&
    !(t.transactionDate && failedPaymentMonths.has(String(t.transactionDate).slice(0, 7)))
  ).length;
  if (!transactions.length) missing.push('Transaction history');
  let debitPoints = 0;
  let debitDescription = 'No failed auto-debit attempts';
  if (failedDebits >= 2) { debitPoints = 20; debitDescription = `${failedDebits} failed auto-debit attempts detected`; }
  else if (failedDebits === 1) { debitPoints = 10; debitDescription = 'One failed auto-debit attempt detected'; }
  score += debitPoints;
  signals.push({ name: 'Failed Auto-Debits', points: debitPoints, description: debitDescription });

  const incomeByMonth = new Map();
  transactions.filter(t => t.transactionType === 'INCOME' && t.status === 'SUCCESS').forEach(t => {
    const month = String(t.transactionDate).slice(0, 7);
    incomeByMonth.set(month, (incomeByMonth.get(month) || 0) + Number(t.amount));
  });
  const monthlyIncome = [...incomeByMonth.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  let incomePoints = 0;
  let incomeDescription = 'No sufficient income trend data';
  if (monthlyIncome.length >= 2) {
    const recent = monthlyIncome[0][1];
    const previous = monthlyIncome.slice(1).reduce((sum, item) => sum + item[1], 0) / (monthlyIncome.length - 1);
    const decline = previous > 0 ? ((previous - recent) / previous) * 100 : 0;
    if (decline > 30) { incomePoints = 20; incomeDescription = `Recent monthly income declined by ${decline.toFixed(1)}%`; }
    else if (decline > 20) { incomePoints = 15; incomeDescription = `Recent monthly income declined by ${decline.toFixed(1)}%`; }
    else if (decline >= 10) { incomePoints = 10; incomeDescription = `Recent monthly income declined by ${decline.toFixed(1)}%`; }
    else incomeDescription = 'No significant recent income decline';
  } else {
    missing.push('Two or more months of income history');
  }
  score += incomePoints;
  signals.push({ name: 'Income Reduction', points: incomePoints, description: incomeDescription });

  const utilization = Number(borrower.creditUtilization);
  let utilizationPoints = 0;
  let utilizationDescription = 'Credit utilization data unavailable';
  if (Number.isFinite(utilization)) {
    if (utilization > 70) { utilizationPoints = 15; utilizationDescription = `Credit utilization is ${utilization}%`; }
    else if (utilization > 50) { utilizationPoints = 10; utilizationDescription = `Credit utilization is ${utilization}%`; }
    else if (utilization >= 30) { utilizationPoints = 5; utilizationDescription = `Credit utilization is ${utilization}%`; }
    else utilizationDescription = `Credit utilization is ${utilization}%`;
  }
  score += utilizationPoints;
  signals.push({ name: 'Credit Utilization', points: utilizationPoints, description: utilizationDescription });

  const partialCount = payments.filter(p => p.paymentStatus === 'PARTIAL').length;
  let partialPoints = 0;
  let partialDescription = 'No partial or skipped payments';
  if (partialCount >= 2) { partialPoints = 10; partialDescription = `${partialCount} repeated partial payments detected`; }
  else if (partialCount === 1) { partialPoints = 5; partialDescription = 'One partial payment detected'; }
  score += partialPoints;
  signals.push({ name: 'Partial or Skipped Payments', points: partialPoints, description: partialDescription });

  score = Math.min(100, Math.max(0, score));
  const insufficient = missing.length > 0;
  const category = insufficient && missing.length >= 2 ? 'INSUFFICIENT_DATA' : classifyScore(score);
  const confidence = missing.length === 0 ? 'HIGH' : missing.length === 1 ? 'MEDIUM' : 'LOW';

  return {
    borrowerId: borrower.id,
    riskScore: score,
    riskCategory: category,
    confidence,
    predictionWindowDays: 30,
    signals,
    recommendedActions: recommendations(category),
    dataLimitations: missing
  };
}

async function calculateAndStore(borrowerId) {
  const borrower = await Borrower.findByPk(borrowerId);
  if (!borrower) throw Object.assign(new Error('Borrower not found'), { status: 404 });
  const loans = await Loan.findAll({ where: { borrowerId } });
  const loanIds = loans.map(l => l.id);
  const payments = loanIds.length ? await Payment.findAll({
    where: { loanId: { [Op.in]: loanIds } },
    order: [['dueDate', 'DESC']],
    limit: 12
  }) : [];
  const transactions = await Transaction.findAll({
    where: { borrowerId },
    order: [['transactionDate', 'DESC']],
    limit: 200
  });
  const result = calculateRisk({ borrower: borrower.toJSON(), payments: payments.map(p => p.toJSON()), transactions: transactions.map(t => t.toJSON()) });
  await RiskHistory.create({
    borrowerId,
    riskScore: result.riskScore,
    riskCategory: result.riskCategory
  });
  const primaryLoan = loans[0] || null;
  await RiskAlert.create({
    borrowerId,
    loanId: primaryLoan?.id || null,
    riskScore: result.riskScore,
    riskCategory: result.riskCategory,
    severity: severityForCategory(result.riskCategory),
    reasons: result.signals.filter(s => s.points > 0),
    recommendedActions: result.recommendedActions,
    status: 'OPEN'
  });
  return result;
}

module.exports = { calculateRisk, classifyScore, recommendations, calculateAndStore };
