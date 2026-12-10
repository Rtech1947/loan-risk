const app = require('./app');
const env = require('./config/env');
const { sequelize } = require('./models');

async function start() {
  try {
    await sequelize.authenticate();
    await sequelize.sync();
    app.listen(env.port, () => console.log(`Loan Risk API listening on port ${env.port}`));
  } catch (error) {
    console.error('Unable to start server:', error.stack || error.message);
    if (error.sql) console.error('Failed SQL:', error.sql);
    process.exit(1);
  }
}
start();
