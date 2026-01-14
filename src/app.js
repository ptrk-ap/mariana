const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const queryRoutes = require('./routes/queryRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Rotas
app.use('/api', queryRoutes);

// Rota raiz
app.get('/', (req, res) => {
  res.json({
    message: 'API de Consulta NLP para Dados SIAFIC',
    endpoints: {
      query: 'POST /api/query',
      metadata: 'GET /api/metadata',
      health: 'GET /api/health'
    }
  });
});

// Error handling
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Erro interno do servidor' });
});

// Inicialização
app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
  console.log(`Acesse: http://localhost:${PORT}`);
});