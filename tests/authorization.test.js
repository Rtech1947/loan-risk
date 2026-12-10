const { Borrower } = require('../src/models');
const { canAccessBorrower } = require('../src/middleware/role.middleware');

test('borrower cannot access another borrower', async () => {
  const original = Borrower.findByPk;
  Borrower.findByPk = async () => ({ id: 2, assignedAnalystId: 1 });
  const req = { params: { id: '2' }, user: { role: 'BORROWER', borrowerId: 1 } };
  let status;
  const res = { status: code => ({ json: () => { status = code; } }) };
  await canAccessBorrower(req, res, () => {});
  Borrower.findByPk = original;
  expect(status).toBe(403);
});

test('analyst cannot access unassigned borrower', async () => {
  const original = Borrower.findByPk;
  Borrower.findByPk = async () => ({ id: 2, assignedAnalystId: 99 });
  const req = { params: { borrowerId: '2' }, user: { role: 'ANALYST', id: 1 } };
  let status;
  const res = { status: code => ({ json: () => { status = code; } }) };
  await canAccessBorrower(req, res, () => {});
  Borrower.findByPk = original;
  expect(status).toBe(403);
});
