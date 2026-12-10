const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const env = require('../src/config/env');
const {
  sequelize, User, Borrower, Loan, Payment, Transaction, RiskAlert, RiskHistory
} = require('../src/models');

async function ensureDatabase() {
  const connection = await mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    ssl: env.db.ssl ? { minVersion: 'TLSv1.2' } : undefined
  });
  await connection.query(`CREATE DATABASE IF NOT EXISTS \`${env.db.name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await connection.end();
}

async function seed() {
  await ensureDatabase();
  await sequelize.sync();

  const models = [User, Borrower, Loan, Payment, Transaction, RiskAlert, RiskHistory];
  const rowCounts = await Promise.all(models.map(model => model.count()));
  if (rowCounts.some(count => count > 0)) {
    throw new Error('Refusing to seed a database that already contains data.');
  }

  const analystPassword = await bcrypt.hash('Analyst@123', 10);
  const borrowerPassword = await bcrypt.hash('Borrower@123', 10);
  const analyst = await User.create({
    name: 'Demo Analyst', email: 'analyst@demo.com', password: analystPassword, role: 'ANALYST'
  });

  const profiles = [
    ['low', 18], ['low', 22], ['low', 25],
    ['watch', 38], ['watch', 45], ['watch', 48], ['watch', 55],
    ['high', 58], ['high', 62], ['high', 68], ['high', 72], ['high', 76],
    ['critical', 82], ['critical', 88], ['critical', 92]
  ];

  for (let i = 0; i < profiles.length; i++) {
    const [tier, utilization] = profiles[i];
    const code = `B${1001 + i}`;
    const monthlyIncome = 42000 + i * 1800;
    const borrower = await Borrower.create({
      borrowerCode: code,
      fullName: `Borrower ${code}`,
      email: `borrower${i + 1}@demo.com`,
      phone: `+1-555-${String(1000 + i).padStart(4, '0')}`,
      monthlyIncome,
      employmentType: i % 3 === 0 ? 'Salaried' : i % 3 === 1 ? 'Self-Employed' : 'Contract',
      creditLimit: 150000,
      creditUtilization: utilization,
      accountStatus: tier === 'critical' ? 'WATCH' : 'ACTIVE',
      assignedAnalystId: analyst.id
    });

    await User.create({
      name: borrower.fullName,
      email: i === 0 ? 'borrower@demo.com' : borrower.email,
      password: borrowerPassword,
      role: 'BORROWER',
      borrowerId: borrower.id
    });

    const loanAmount = 250000 + i * 25000;
    const emiAmount = 12000 + i * 900;
    const loan = await Loan.create({
      borrowerId: borrower.id,
      loanNumber: `LN-${20260001 + i}`,
      loanAmount,
      emiAmount,
      outstandingBalance: Math.round(loanAmount * (0.25 + utilization / 200)),
      interestRate: 9.5 + (i % 5),
      startDate: '2025-01-15',
      endDate: '2028-01-15',
      nextDueDate: '2026-12-05',
      loanStatus: tier === 'critical' ? 'OVERDUE' : 'ACTIVE'
    });

    const delayCount = tier === 'low' ? 0 : tier === 'watch' ? (i % 3 === 0 ? 1 : 2) : tier === 'high' ? 2 + (i % 2) : 3 + (i % 2);
    const partialCount = tier === 'low' ? 0 : tier === 'watch' ? (i % 2) : tier === 'high' ? 1 : 2;
    const failedCount = tier === 'low' ? 0 : tier === 'watch' ? (i % 3 === 0 ? 1 : 0) : tier === 'high' ? 1 + (i % 2) : 2;

    for (let m = 0; m < 6; m++) {
      const dueDate = `2026-${String(6 - m).padStart(2, '0')}-05`;
      let paymentStatus = 'PAID';
      let amountPaid = emiAmount;
      let daysPastDue = 0;
      if (m < partialCount) {
        paymentStatus = 'PARTIAL';
        amountPaid = Math.round(emiAmount * 0.6);
      } else if (m < delayCount) {
        paymentStatus = 'FAILED';
        amountPaid = 0;
        daysPastDue = 8 + m * 4;
      }
      await Payment.create({
        loanId: loan.id,
        dueDate,
        paymentDate: paymentStatus === 'FAILED' ? null : dueDate,
        amountDue: emiAmount,
        amountPaid,
        paymentStatus,
        daysPastDue
      });

      const monthFactor = tier === 'critical' ? 0.72 - m * 0.01 : tier === 'high' ? 0.85 - m * 0.01 : 1;
      await Transaction.create({
        borrowerId: borrower.id,
        transactionDate: dueDate,
        transactionType: 'INCOME',
        amount: Math.round(monthlyIncome * monthFactor),
        category: 'Salary',
        status: 'SUCCESS',
        description: 'Monthly salary inflow'
      });
      await Transaction.create({
        borrowerId: borrower.id,
        transactionDate: dueDate,
        transactionType: 'EXPENSE',
        amount: Math.round(monthlyIncome * (0.55 + utilization / 1000)),
        category: 'Living Expenses',
        status: 'SUCCESS',
        description: 'Monthly household expenses'
      });
      await Transaction.create({
        borrowerId: borrower.id,
        transactionDate: dueDate,
        transactionType: 'EMI_DEBIT',
        amount: emiAmount,
        category: 'EMI',
        status: m < failedCount ? 'FAILED' : 'SUCCESS',
        description: m < failedCount ? 'Auto-debit failed due to insufficient balance' : 'Auto-debit successful'
      });
    }
  }

  console.log(`Seeded 1 analyst and ${profiles.length} borrowers (3 LOW, 4 WATCHLIST, 5 HIGH_RISK, 3 CRITICAL).`);
  await sequelize.close();
}

seed().catch(async error => {
  console.error('Seed failed:', error.message);
  try { await sequelize.close(); } catch (_) {}
  process.exit(1);
});
