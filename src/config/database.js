const { Sequelize } = require('sequelize');
const env = require('./env');

const sequelize = new Sequelize(env.db.name, env.db.user, env.db.password, {
  host: env.db.host,
  port: env.db.port,
  dialect: 'mysql',
  dialectOptions: env.db.ssl ? { ssl: { minVersion: 'TLSv1.2' } } : {},
  logging: env.nodeEnv === 'development' ? console.log : false,
  pool: { max: 10, min: 0, acquire: 30000, idle: 10000 },
  define: { underscored: false, timestamps: true }
});

module.exports = sequelize;
