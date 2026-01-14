class QueryBuilder {
  constructor() {
    // Mapeamento de operações SQL
    this.sqlOperations = {
      'SUM': 'SUM',
      'AVG': 'AVG',
      'COUNT': 'COUNT',
      'MAX': 'MAX',
      'MIN': 'MIN'
    };
    
    // Configurações
    this.defaultTableName = 'execucao';
    this.maxResults = 1000; // Limite de resultados por segurança
  }

  // Constrói a consulta SQL completa
  buildQuery(entities, values, filters, tableName = null) {
    const table = tableName || this.defaultTableName;
    
    // Validação básica
    if (!Array.isArray(values) || values.length === 0) {
      throw new Error('Pelo menos um valor deve ser especificado para a consulta');
    }
    
    // 1. Construir SELECT clause
    const selectClause = this.buildSelectClause(entities, values);
    
    // 2. Construir FROM clause
    const fromClause = this.buildFromClause(table);
    
    // 3. Construir WHERE clause (se houver filtros)
    const whereClause = this.buildWhereClause(filters);
    
    // 4. Construir GROUP BY clause (se houver entidades)
    const groupByClause = this.buildGroupByClause(entities);
    
    // 5. Construir ORDER BY clause
    const orderByClause = this.buildOrderByClause(values, entities);
    
    // 6. Construir LIMIT clause
    const limitClause = this.buildLimitClause();
    
    // Montar query completa
    let query = `${selectClause} ${fromClause}`;
    
    if (whereClause) {
      query += ` ${whereClause}`;
    }
    
    if (groupByClause) {
      query += ` ${groupByClause}`;
    }
    
    if (orderByClause) {
      query += ` ${orderByClause}`;
    }
    
    query += ` ${limitClause}`;
    
    // Validação final da query
    this.validateQuery(query);
    
    return query.trim();
  }

  // Constrói a cláusula SELECT
  buildSelectClause(entities, values) {
    const selectParts = [];
    
    // Adiciona colunas de entidades (para agrupamento)
    entities.forEach(entity => {
      if (entity.coluna && typeof entity.coluna === 'string') {
        selectParts.push(this.escapeIdentifier(entity.coluna));
      }
    });
    
    // Adiciona operações sobre valores
    values.forEach(value => {
      const operation = this.sqlOperations[value.operacao] || 'SUM';
      const column = value.coluna;
      
      if (!column || typeof column !== 'string') {
        throw new Error(`Coluna inválida para valor: ${JSON.stringify(value)}`);
      }
      
      const alias = `${column}_${value.operacao.toLowerCase()}`;
      const escapedColumn = this.escapeIdentifier(column);
      
      selectParts.push(`${operation}(${escapedColumn}) AS ${this.escapeIdentifier(alias)}`);
    });
    
    // Se não houver colunas selecionadas, seleciona tudo (para COUNT(*))
    if (selectParts.length === 0) {
      selectParts.push('*');
    }
    
    return `SELECT ${selectParts.join(', ')}`;
  }

  // Constrói a cláusula FROM
  buildFromClause(tableName) {
    if (!tableName || typeof tableName !== 'string') {
      throw new Error('Nome da tabela é obrigatório');
    }
    
    return `FROM ${this.escapeIdentifier(tableName)}`;
  }

  // Constrói a cláusula WHERE
  buildWhereClause(filters) {
    if (!Array.isArray(filters) || filters.length === 0) {
      return '';
    }
    
    const conditions = [];
    
    filters.forEach(filter => {
      if (filter.coluna && filter.valor !== undefined && filter.operador) {
        const escapedColumn = this.escapeIdentifier(filter.coluna);
        const formattedValue = this.formatValue(filter.valor, filter.operador);
        
        conditions.push(`${escapedColumn} ${filter.operador} ${formattedValue}`);
      }
    });
    
    if (conditions.length === 0) {
      return '';
    }
    
    return `WHERE ${conditions.join(' AND ')}`;
  }

  // Constrói a cláusula GROUP BY
  buildGroupByClause(entities) {
    if (!Array.isArray(entities) || entities.length === 0) {
      return '';
    }
    
    const groupByColumns = [];
    
    entities.forEach(entity => {
      if (entity.coluna && typeof entity.coluna === 'string') {
        groupByColumns.push(this.escapeIdentifier(entity.coluna));
      }
    });
    
    if (groupByColumns.length === 0) {
      return '';
    }
    
    return `GROUP BY ${groupByColumns.join(', ')}`;
  }

  // Constrói a cláusula ORDER BY
  buildOrderByClause(values, entities) {
    // Se houver valores, ordena pelo primeiro valor (maior primeiro para SUM, AVG, MAX)
    if (Array.isArray(values) && values.length > 0) {
      const firstValue = values[0];
      const alias = `${firstValue.coluna}_${firstValue.operacao.toLowerCase()}`;
      
      // Para COUNT, ordena descendente também
      // Para MIN, ordena ascendente
      const orderDirection = firstValue.operacao === 'MIN' ? 'ASC' : 'DESC';
      
      return `ORDER BY ${this.escapeIdentifier(alias)} ${orderDirection}`;
    }
    
    // Se não houver valores mas houver entidades, ordena pela primeira entidade
    if (Array.isArray(entities) && entities.length > 0) {
      const firstEntity = entities[0];
      return `ORDER BY ${this.escapeIdentifier(firstEntity.coluna)} ASC`;
    }
    
    return '';
  }

  // Constrói a cláusula LIMIT
  buildLimitClause() {
    return `LIMIT ${this.maxResults}`;
  }

  // Formata valores para SQL
  formatValue(value, operator) {
    if (value === null || value === undefined) {
      return 'NULL';
    }
    
    // Para operador LIKE, adiciona wildcards
    if (operator.toUpperCase() === 'LIKE') {
      return `'%${this.escapeString(value)}%'`;
    }
    
    // Para números
    if (typeof value === 'number') {
      return value;
    }
    
    // Para strings que parecem números
    if (/^\d+(\.\d+)?$/.test(value)) {
      return parseFloat(value);
    }
    
    // Para códigos numéricos como strings
    if (/^\d+$/.test(value)) {
      return `'${value}'`;
    }
    
    // Para strings normais
    return `'${this.escapeString(value)}'`;
  }

  // Escapa strings para SQL
  escapeString(str) {
    if (typeof str !== 'string') {
      str = String(str);
    }
    
    // Escapa aspas simples (MySQL)
    return str.replace(/'/g, "''");
  }

  // Escapa identificadores (nomes de colunas/tabelas)
  escapeIdentifier(identifier) {
    if (typeof identifier !== 'string') {
      throw new Error(`Identificador deve ser string: ${identifier}`);
    }
    
    // Remove espaços e caracteres perigosos
    const cleanIdentifier = identifier.replace(/[^a-zA-Z0-9_]/g, '');
    
    if (!cleanIdentifier) {
      throw new Error(`Identificador inválido após limpeza: ${identifier}`);
    }
    
    // Usa backticks para MySQL
    return `\`${cleanIdentifier}\``;
  }

  // Valida a query SQL gerada
  validateQuery(query) {
    // Verifica se a query não está vazia
    if (!query || typeof query !== 'string' || query.trim().length === 0) {
      throw new Error('Query SQL gerada está vazia');
    }
    
    // Verifica padrões perigosos (SQL injection básico)
    const dangerousPatterns = [
      /DROP\s+TABLE/i,
      /DELETE\s+FROM/i,
      /UPDATE\s+.+\s+SET/i,
      /INSERT\s+INTO/i,
      /TRUNCATE\s+TABLE/i,
      /--\s+/,
      /;\s*$/,
      /UNION\s+SELECT/i
    ];
    
    for (const pattern of dangerousPatterns) {
      if (pattern.test(query)) {
        throw new Error(`Query contém padrão potencialmente perigoso: ${pattern}`);
      }
    }
    
    // Verifica estrutura básica
    if (!query.toUpperCase().includes('SELECT')) {
      throw new Error('Query deve conter cláusula SELECT');
    }
    
    if (!query.toUpperCase().includes('FROM')) {
      throw new Error('Query deve conter cláusula FROM');
    }
    
    return true;
  }

  // Método para construir query de contagem (para paginação)
  buildCountQuery(filters, tableName = null) {
    const table = tableName || this.defaultTableName;
    const fromClause = this.buildFromClause(table);
    const whereClause = this.buildWhereClause(filters);
    
    let query = `SELECT COUNT(*) as total ${fromClause}`;
    
    if (whereClause) {
      query += ` ${whereClause}`;
    }
    
    return query;
  }

  // Método para debug - mostra partes da query
  debugQueryParts(entities, values, filters) {
    return {
      select: this.buildSelectClause(entities, values),
      from: this.buildFromClause(this.defaultTableName),
      where: this.buildWhereClause(filters),
      groupBy: this.buildGroupByClause(entities),
      orderBy: this.buildOrderByClause(values, entities),
      limit: this.buildLimitClause(),
      fullQuery: this.buildQuery(entities, values, filters)
    };
  }

  // Configura o limite máximo de resultados
  setMaxResults(max) {
    if (typeof max !== 'number' || max <= 0 || max > 10000) {
      throw new Error('Limite deve ser um número entre 1 e 10000');
    }
    this.maxResults = max;
  }

  // Método original mantido para compatibilidade
  buildAdvancedQuery(data, config) {
    return this.buildQuery(data.entities, data.values, data.filters);
  }
}

module.exports = QueryBuilder;