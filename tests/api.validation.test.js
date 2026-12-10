const request = require('supertest');
const app = require('../src/app');

test('login rejects missing credentials', async () => {
  const response = await request(app).post('/api/auth/login').send({});
  expect(response.status).toBe(400);
  expect(response.body.success).toBe(false);
});

test('health endpoint responds successfully', async () => {
  const response = await request(app).get('/health');
  expect(response.status).toBe(200);
  expect(response.body.data.status).toBe('ok');
});
