// MySQL connection using mysql2
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'db',
  user: process.env.DB_USER || 'user',
  password: process.env.DB_PASS || 'pass',
  database: process.env.DB_NAME || 'uploads',
  waitForConnections: true,
  connectionLimit: 10
});

module.exports = pool;
