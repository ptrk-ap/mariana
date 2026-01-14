const mysql = require('mysql2/promise');
require('dotenv').config();

// Configuração do pool de conexões MySQL
const poolConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'siafic',
  
  // Configurações do pool
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  
  // Configurações de conexão
  connectTimeout: 10000, // 10 segundos
  charset: 'utf8mb4',
  timezone: 'local',
  
  // Habilita suporte a múltiplos resultados
  multipleStatements: false,
};

// Cria o pool de conexões
const pool = mysql.createPool(poolConfig);

// Função para testar conexão
async function testConnection() {
  try {
    const connection = await pool.getConnection();
    console.log('✅ Conexão com MySQL estabelecida com sucesso!');
    
    // Testa uma consulta simples
    const [result] = await connection.query('SELECT 1 + 1 AS result');
    console.log(`✅ Teste de consulta: 1 + 1 = ${result[0].result}`);
    
    connection.release();
    return true;
  } catch (error) {
    console.error('❌ Erro na conexão com MySQL:', error.message);
    console.error('Verifique:');
    console.error('1. MySQL está rodando (XAMPP Apache & MySQL)');
    console.error('2. Banco "siafic" existe');
    console.error('3. Credenciais no .env estão corretas');
    console.error('4. Porta 3306 está acessível');
    return false;
  }
}

// Middleware para injetar pool nas requisições (opcional)
function databaseMiddleware(req, res, next) {
  req.db = {
    pool,
    testConnection
  };
  next();
}

module.exports = {
  pool,
  testConnection,
  databaseMiddleware
};

// NÃO há função executeQuery exportada!