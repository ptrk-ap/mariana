const express = require('express');
const router = express.Router();
const queryController = require('../controllers/queryController');
const { pool, testConnection } = require('../config/database'); // Importar pool aqui também

const requestLogger = (req, res, next) => {
  const start = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`${req.method} ${req.originalUrl} - ${res.statusCode} - ${duration}ms`);
  });
  
  next();
};

router.use(requestLogger);

router.post('/query', async (req, res, next) => {
  try {
    const { query } = req.body;
    
    if (!query || typeof query !== 'string' || query.trim().length === 0) {
      return res.status(400).json({
        error: 'Query inválida',
        message: 'O campo "query" é obrigatório e deve ser uma string não vazia',
        example: { "query": "soma das despesas pagas por fonte" },
        suggestions: await queryController.getSuggestions()
      });
    }
    
    const result = await queryController.processQuery(query.trim());
    res.status(200).json(result);
    
  } catch (error) {
    console.error('Erro na rota /query:', error.message);
    
    let statusCode = 500;
    let errorMessage = error.message;
    
    if (error.message.includes('Nenhuma coluna') || 
        error.message.includes('Query inválida')) {
      statusCode = 400;
    } else if (error.message.includes('não encontrada') || 
               error.message.includes('Tabela não encontrada')) {
      statusCode = 404;
    } else if (error.message.includes('conectar ao banco')) {
      statusCode = 503;
      errorMessage = 'Serviço de banco de dados indisponível';
    }
    
    res.status(statusCode).json({
      error: errorMessage,
      type: error.name || 'InternalError',
      timestamp: new Date().toISOString(),
      suggestions: await queryController.getSuggestions()
    });
  }
});

router.get('/metadata', async (req, res) => {
  try {
    const metadata = await queryController.getSuggestions();
    res.status(200).json(metadata);
  } catch (error) {
    res.status(500).json({
      error: 'Erro ao obter metadados',
      message: error.message
    });
  }
});

router.get('/health', async (req, res) => {
  try {
    const healthCheck = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      services: {
        api: 'operational',
        database: 'checking...',
        nlp_processor: 'checking...'
      },
      uptime: process.uptime(),
      memory: {
        rss: `${Math.round(process.memoryUsage().rss / 1024 / 1024)}MB`,
        heapTotal: `${Math.round(process.memoryUsage().heapTotal / 1024 / 1024)}MB`,
        heapUsed: `${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`
      }
    };
    
    const dbConnected = await testConnection();
    healthCheck.services.database = dbConnected ? 'connected' : 'disconnected';
    
    try {
      await queryController.ensureInitialized();
      healthCheck.services.nlp_processor = 'initialized';
    } catch (error) {
      healthCheck.services.nlp_processor = 'error';
      healthCheck.nlp_error = error.message;
    }
    
    if (healthCheck.services.database === 'disconnected' || 
        healthCheck.services.nlp_processor === 'error') {
      healthCheck.status = 'degraded';
    }
    
    res.status(200).json(healthCheck);
    
  } catch (error) {
    res.status(503).json({
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Rota para debug de filtros
router.post('/debug-filters', async (req, res) => {
  try {
    const { query } = req.body;
    
    if (!query) {
      return res.status(400).json({
        error: 'Query não fornecida',
        example: { "query": "despesas na SETRAP" }
      });
    }
    
    const debugInfo = await queryController.debugFilters(query);
    
    res.status(200).json(debugInfo);
    
  } catch (error) {
    res.status(500).json({
      error: 'Erro no debug de filtros',
      message: error.message
    });
  }
});

router.get('/system-info', async (req, res) => {
  try {
    const systemInfo = await queryController.getSystemInfo();
    res.status(200).json(systemInfo);
  } catch (error) {
    res.status(500).json({
      error: 'Erro ao obter informações do sistema',
      message: error.message
    });
  }
});

router.get('/test-connection', async (req, res) => {
  try {
    const connected = await testConnection();
    
    if (connected) {
      res.status(200).json({
        message: '✅ Conexão com o banco de dados estabelecida com sucesso!',
        database: process.env.DB_NAME,
        host: process.env.DB_HOST,
        timestamp: new Date().toISOString()
      });
    } else {
      res.status(503).json({
        message: '❌ Falha na conexão com o banco de dados',
        suggestion: 'Verifique se o MySQL (XAMPP) está rodando',
        timestamp: new Date().toISOString()
      });
    }
  } catch (error) {
    res.status(500).json({
      error: 'Erro ao testar conexão',
      message: error.message
    });
  }
});

// Rota para listar tabelas do banco (CORREÇÃO: usar pool.execute)
router.get('/tables', async (req, res) => {
  try {
    const [tables] = await pool.execute('SHOW TABLES');
    
    res.status(200).json({
      database: process.env.DB_NAME,
      tables: tables.map(row => Object.values(row)[0]),
      count: tables.length,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      error: 'Erro ao listar tabelas',
      message: error.message,
      suggestion: 'Verifique as permissões do usuário do banco'
    });
  }
});

module.exports = router;