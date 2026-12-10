const { calculateRisk, classifyScore } = require('../src/services/riskEngine.service');

const borrower = { id: 1, creditUtilization: 20 };

test('classifies risk score boundaries', () => {
  expect(classifyScore(24)).toBe('LOW');
  expect(classifyScore(25)).toBe('WATCHLIST');
  expect(classifyScore(50)).toBe('HIGH_RISK');
  expect(classifyScore(75)).toBe('CRITICAL');
});

test('calculates deterministic payment and failed debit signals', () => {
  const result = calculateRisk({
    borrower: { ...borrower, creditUtilization: 75 },
    payments: [
      { daysPastDue: 12, paymentStatus: 'FAILED' },
      { daysPastDue: 8, paymentStatus: 'FAILED' },
      { daysPastDue: 3, paymentStatus: 'PAID' }
    ],
    transactions: [
      { transactionType: 'EMI_DEBIT', status: 'FAILED', transactionDate: '2026-11-01', amount: 1000 },
      { transactionType: 'EMI_DEBIT', status: 'FAILED', transactionDate: '2026-10-01', amount: 1000 },
      { transactionType: 'INCOME', status: 'SUCCESS', transactionDate: '2026-11-01', amount: 7000 },
      { transactionType: 'INCOME', status: 'SUCCESS', transactionDate: '2026-10-01', amount: 10000 }
    ]
  });
  expect(result.riskScore).toBe(75);
  expect(result.riskCategory).toBe('CRITICAL');
  expect(result.signals.find(s => s.name === 'Failed Auto-Debits').points).toBe(20);
});

test('missing history produces insufficient or low confidence result', () => {
  const result = calculateRisk({ borrower, payments: [], transactions: [] });
  expect(result.riskCategory).toBe('INSUFFICIENT_DATA');
  expect(result.confidence).toBe('LOW');
  expect(result.dataLimitations).toContain('Payment history');
});

test('detects income reduction in the correct threshold', () => {
  const result = calculateRisk({
    borrower,
    payments: [{ daysPastDue: 0, paymentStatus: 'PAID' }],
    transactions: [
      { transactionType: 'INCOME', status: 'SUCCESS', transactionDate: '2026-11-01', amount: 7500 },
      { transactionType: 'INCOME', status: 'SUCCESS', transactionDate: '2026-10-01', amount: 10000 }
    ]
  });
  expect(result.signals.find(s => s.name === 'Income Reduction').points).toBe(15);
});
