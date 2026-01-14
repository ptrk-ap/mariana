const NLPProcessor = require('../services/nlpProcessor');
const QueryBuilder = require('../services/queryBuilder');
const DataLoader = require('../services/dataLoader');
const CurrencyFormatter = require('../utils/currencyFormatter');
const { pool } = require('../config/database'); // Importar o pool, não executeQuery

class QueryController {
  constructor() {
    this.dataLoader = new DataLoader('./data');
    this.isInitialized = false;
    this.mnemonicosMap = new Map();
    this.initialize();
  }

  async initialize() {
    try {
      console.log('🔄 Inicializando QueryController...');
      
      this.dimensoes = await this.dataLoader.loadDimensoes();
      this.valores = await this.dataLoader.loadValores();
      this.filterData = await this.dataLoader.loadFilterData();
      
      await this.carregarMnemonicos();
      
      this.nlpProcessor = new NLPProcessor(this.dimensoes, this.valores);
      this.queryBuilder = new QueryBuilder();
      
      this.isInitialized = true;
      console.log('✅ QueryController inicializado com sucesso!');
      console.log(`📊 Dimensões carregadas: ${Object.keys(this.dimensoes).length}`);
      console.log(`💰 Valores carregados: ${Object.keys(this.valores).length}`);
      console.log(`🔍 Filtros carregados: ${Object.keys(this.filterData).length}`);
      console.log(`🏢 Mnemônicos únicos carregados: ${this.mnemonicosMap.size}`);
      
      if (this.mnemonicosMap.size > 0) {
        console.log('\n🏢 Mnemônicos disponíveis (únicos):');
        this.mnemonicosMap.forEach((dados, mnemonicoUpper) => {
          console.log(`   ${dados.mnemonico} (${dados.codigo}): ${dados.descricao}`);
        });
      }
      
    } catch (error) {
      console.error('❌ Erro na inicialização do QueryController:', error);
      throw error;
    }
  }

  async carregarMnemonicos() {
    try {
      if (!this.filterData.unidade_gestora) {
        console.log('⚠️  Nenhum dado de unidade gestora encontrado');
        return;
      }
      
      this.mnemonicosMap.clear();
      
      this.filterData.unidade_gestora.forEach(item => {
        if (item.mnemonico && item.codigo) {
          const mnemonicoUpper = item.mnemonico.toUpperCase().trim();
          
          if (!this.mnemonicosMap.has(mnemonicoUpper)) {
            this.mnemonicosMap.set(mnemonicoUpper, {
              codigo: item.codigo,
              mnemonico: item.mnemonico,
              descricao: item.descricao,
              lower: item.mnemonico.toLowerCase(),
              noAccent: mnemonicoUpper.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            });
          } else {
            console.warn(`⚠️  Mnemônico duplicado ignorado: ${item.mnemonico}`);
          }
        }
      });
      
      console.log(`✅ ${this.mnemonicosMap.size} mnemônicos únicos carregados do CSV`);
      
    } catch (error) {
      console.error('❌ Erro ao carregar mnemônicos:', error);
    }
  }

  buscarMnemonicosNaQuery(query) {
    const resultados = [];
    const queryUpper = query.toUpperCase();
    const queryLower = query.toLowerCase();
    const queryNoAccent = queryUpper.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    
    this.mnemonicosMap.forEach((dados, mnemonicoUpper) => {
      let encontrado = false;
      let termoEncontrado = '';
      let tipoBusca = '';
      
      if (queryUpper.includes(mnemonicoUpper)) {
        encontrado = true;
        termoEncontrado = dados.mnemonico;
        tipoBusca = 'uppercase';
      } else if (queryLower.includes(dados.lower)) {
        encontrado = true;
        termoEncontrado = dados.mnemonico;
        tipoBusca = 'lowercase';
      } else if (queryNoAccent.includes(dados.noAccent)) {
        encontrado = true;
        termoEncontrado = dados.mnemonico;
        tipoBusca = 'no_accent';
      }
      
      if (!encontrado) {
        const regex = new RegExp(`\\b${mnemonicoUpper}\\b`, 'i');
        if (regex.test(query)) {
          encontrado = true;
          termoEncontrado = dados.mnemonico;
          tipoBusca = 'isolated_word';
        }
      }
      
      if (encontrado) {
        resultados.push({
          codigo: dados.codigo,
          mnemonico: dados.mnemonico,
          descricao: dados.descricao,
          termo_encontrado: termoEncontrado,
          tipo_busca: tipoBusca,
          confidence: 0.9
        });
      }
    });
    
    return resultados;
  }

  async ensureInitialized() {
    if (!this.isInitialized) {
      await this.initialize();
    }
  }

  async processQuery(userQuery) {
    await this.ensureInitialized();
    
    if (!userQuery || typeof userQuery !== 'string') {
      throw new Error('Query inválida. Deve ser uma string não vazia.');
    }
    
    if (userQuery.length > 1000) {
      throw new Error('Query muito longa. Máximo 1000 caracteres.');
    }
    
    console.log(`\n📝 PROCESSANDO QUERY: "${userQuery}"`);
    const startTime = Date.now();
     
    try {
      const entities = this.nlpProcessor.extractEntities(userQuery);
      const values = this.nlpProcessor.extractValues(userQuery);
      let filters = this.nlpProcessor.extractFilters(userQuery, this.filterData);
      
      console.log('\n📊 COMPONENTES EXTRAÍDOS:');
      console.log(`   Entidades: ${entities.length}`);
      console.log(`   Valores: ${values.length}`);
      console.log(`   Filtros: ${filters.length}`);
      
      if (filters.length === 0) {
        console.log('\n⚠️  VERIFICANDO FALLBACK PARA MNEMÔNICOS...');
        
        const mnemonicosEncontrados = this.buscarMnemonicosNaQuery(userQuery);
        
        if (mnemonicosEncontrados.length > 0) {
          console.log(`   ✅ Encontrado(s) ${mnemonicosEncontrados.length} mnemônico(s) na query:`);
          
          const primeiroMnemonico = mnemonicosEncontrados[0];
          console.log(`   → ${primeiroMnemonico.mnemonico} (${primeiroMnemonico.tipo_busca}): ${primeiroMnemonico.descricao}`);
          
          filters.push({
            entidade: 'unidade_gestora',
            coluna: 'unidade_gestora',
            valor: primeiroMnemonico.codigo,
            operador: '=',
            matched_term: primeiroMnemonico.termo_encontrado,
            matched_type: `fallback_mnemonico_${primeiroMnemonico.tipo_busca}`,
            confidence: primeiroMnemonico.confidence,
            debug_info: {
              mnemonico_original: primeiroMnemonico.mnemonico,
              descricao: primeiroMnemonico.descricao,
              total_encontrados: mnemonicosEncontrados.length
            }
          });
          
          console.log(`   🎯 Adicionado filtro: unidade_gestora = ${primeiroMnemonico.codigo}`);
        } else {
          console.log('   ❌ Nenhum mnemônico conhecido encontrado na query');
        }
      }
      
      if (values.length === 0) {
        throw new Error('Nenhuma coluna de valor encontrada na consulta. Exemplos: "despesas pagas", "despesas empenhadas"');
      }
      
      const sqlQuery = this.queryBuilder.buildQuery(entities, values, filters);
      console.log(`\n🔧 SQL GERADO: ${sqlQuery.substring(0, 150)}${sqlQuery.length > 150 ? '...' : ''}`);
      
      // CORREÇÃO AQUI: Usar pool.execute() em vez de executeQuery()
      const [results] = await pool.execute(sqlQuery);
      
      const formattedResults = CurrencyFormatter.formatQueryResults(results, values);
      const formattedTotals = CurrencyFormatter.calculateFormattedTotals(results, values);
      const processingTime = Date.now() - startTime;
      
      const response = {
        query: userQuery,
        sqlQuery: sqlQuery,
        parameters: {
          entities: entities,
          values: values,
          filters: filters
        },
        results: formattedResults,
        totals: formattedTotals,
        metadata: {
          rowCount: results.length,
          processingTime: `${processingTime}ms`,
          generatedAt: new Date().toISOString(),
          currency: 'BRL',
          formattedColumns: values.map(v => `${v.coluna}_${v.operacao.toLowerCase()}_formatado`),
          queryComplexity: this.calculateQueryComplexity(entities, values, filters),
          mnemonicos_detectados: filters
            .filter(f => f.matched_type?.includes('mnemonico'))
            .map(f => ({
              termo: f.matched_term,
              codigo: f.valor,
              tipo: f.matched_type
            }))
        }
      };
      
      console.log(`\n✅ QUERY PROCESSADA EM ${processingTime}ms`);
      console.log(`   Resultados: ${results.length} linha(s)`);
      console.log(`   Filtros aplicados: ${filters.length}`);
      
      if (filters.length > 0) {
        filters.forEach((f, i) => {
          console.log(`   Filtro ${i + 1}: ${f.entidade} = ${f.valor} (${f.matched_type})`);
        });
      }
      
      return response;
      
    } catch (error) {
      console.error('❌ ERRO AO PROCESSAR QUERY:', {
        query: userQuery,
        error: error.message,
        stack: error.stack
      });
      
      if (error.code === 'ER_NO_SUCH_TABLE') {
        throw new Error('Tabela não encontrada no banco de dados. Verifique se a tabela "execucao" existe.');
      }
      
      if (error.code === 'ER_BAD_FIELD_ERROR') {
        throw new Error('Coluna não encontrada na tabela. Verifique os arquivos CSV de configuração.');
      }
      
      if (error.code === 'ECONNREFUSED') {
        throw new Error('Não foi possível conectar ao banco de dados. Verifique se o MySQL está rodando.');
      }
      
      throw error;
    }
  }

  calculateQueryComplexity(entities, values, filters) {
    let complexity = 0;
    complexity += entities.length * 2;
    complexity += values.length * 3;
    complexity += filters.length * 1;
    
    if (complexity <= 3) return 'Baixa';
    if (complexity <= 6) return 'Média';
    if (complexity <= 10) return 'Alta';
    return 'Muito Alta';
  }

  async getSuggestions() {
    await this.ensureInitialized();
    
    const mnemonicosUnicos = [];
    this.mnemonicosMap.forEach(dados => {
      mnemonicosUnicos.push({
        codigo: dados.codigo,
        mnemonico: dados.mnemonico,
        descricao: dados.descricao
      });
    });
    
    const exemplosComMnemonicos = mnemonicosUnicos.length > 0
      ? [
          `soma das despesas pagas por fonte na ${mnemonicosUnicos[0].mnemonico}`,
          `despesas empenhadas por ação na ${mnemonicosUnicos[1]?.mnemonico || 'SESA'}`,
          `média das despesas pagas por categoria na ${mnemonicosUnicos[2]?.mnemonico || 'SEDUC'}`,
          `total de despesas liquidadas por função no ${mnemonicosUnicos[3]?.mnemonico || 'SEFAZ'}`,
          "despesas fixadas por grupo de despesa",
          "soma das despesas pagas e despesas empenhadas por fonte e ação",
          "contar o número de ações por unidade gestora",
          `máximo de despesas pagas por fonte na ${mnemonicosUnicos[4]?.mnemonico || 'SEAGRI'}`,
          "mínimo de despesas empenhadas por categoria"
        ]
      : [
          "soma das despesas pagas por fonte",
          "despesas empenhadas por ação na secretaria de saúde",
          "média das despesas pagas por categoria econômica",
          "total de despesas liquidadas por função e subfunção",
          "despesas fixadas por grupo de despesa",
          "soma das despesas pagas e despesas empenhadas por fonte e ação",
          "contar o número de ações por unidade gestora",
          "máximo de despesas pagas por fonte",
          "mínimo de despesas empenhadas por categoria"
        ];
    
    return {
      system: 'SIAFIC-NLP - Sistema de Consulta em Linguagem Natural',
      version: '1.0.0',
      description: 'Converta perguntas em português para consultas SQL automaticamente',
      
      exemplos: exemplosComMnemonicos,
      
      entidades_disponiveis: Object.entries(this.dimensoes).map(([desc, col]) => ({
        descricao: desc,
        coluna: col,
        exemplo_uso: `"...por ${desc}"`
      })),
      
      valores_disponiveis: Object.entries(this.valores).map(([desc, col]) => ({
        descricao: desc,
        coluna: col,
        exemplo_uso: `"soma das ${desc}"`
      })),
      
      operacoes_suportadas: [
        { nome: 'soma', operacao: 'SUM', descricao: 'Soma dos valores' },
        { nome: 'média', operacao: 'AVG', descricao: 'Média dos valores' },
        { nome: 'contar', operacao: 'COUNT', descricao: 'Contagem de registros' },
        { nome: 'máximo', operacao: 'MAX', descricao: 'Valor máximo' },
        { nome: 'mínimo', operacao: 'MIN', descricao: 'Valor mínimo' }
      ],
      
      dicas: [
        "Use palavras como 'por' para indicar agrupamento",
        `Use mnemônicos como ${mnemonicosUnicos.slice(0, 3).map(m => m.mnemonico).join(', ')} para filtrar`,
        "Combine múltiplas entidades (ex: 'por fonte e ação')",
        "Especifique a operação (ex: 'soma', 'média', 'total')",
        "Os valores são automaticamente formatados como R$",
        "Você pode usar códigos ou descrições completas"
      ],
      
      mnemonicos_disponiveis: mnemonicosUnicos,
      
      moeda: 'Real Brasileiro (R$)',
      formato_moeda: 'Valores exibidos como R$ 1.234.567,89',
      
      limites: {
        max_query_length: 1000,
        max_results: 1000,
        timeout: 30000
      }
    };
  }

  async getSystemInfo() {
    await this.ensureInitialized();
    
    const mnemonicosUnicos = [];
    this.mnemonicosMap.forEach(dados => {
      mnemonicosUnicos.push({
        codigo: dados.codigo,
        mnemonico: dados.mnemonico,
        descricao: dados.descricao
      });
    });
    
    return {
      status: 'operacional',
      initialized: this.isInitialized,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      config: {
        dimensoes_count: Object.keys(this.dimensoes).length,
        valores_count: Object.keys(this.valores).length,
        filtros_count: Object.keys(this.filterData).length,
        mnemonicos_count: mnemonicosUnicos.length,
        mnemonicos_sample: mnemonicosUnicos.slice(0, 5)
      }
    };
  }
  
  async debugFilters(query) {
    await this.ensureInitialized();
    
    console.log('\n🔍 DEBUG AVANÇADO DE FILTROS');
    console.log('=============================');
    console.log(`Query: "${query}"`);
    
    const filters = this.nlpProcessor.debugFilterSearch(query, this.filterData);
    
    const mnemonicosEncontrados = this.buscarMnemonicosNaQuery(query);
    
    console.log('\n🔎 BUSCA DINÂMICA DE MNEMÔNICOS:');
    if (mnemonicosEncontrados.length > 0) {
      console.log(`   Encontrados ${mnemonicosEncontrados.length} mnemônico(s):`);
      mnemonicosEncontrados.forEach((m, i) => {
        console.log(`   ${i + 1}. ${m.mnemonico} (${m.codigo}, ${m.tipo_busca}): ${m.descricao}`);
      });
    } else {
      console.log('   Nenhum mnemônico encontrado na busca dinâmica');
    }
    
    return {
      query: query,
      filters_found: filters,
      mnemonicos_encontrados_dinamicamente: mnemonicosEncontrados,
      total_mnemonicos_disponiveis: this.mnemonicosMap.size,
      mnemonicos_unicos: Array.from(this.mnemonicosMap.values()).map(dados => ({
        mnemonico: dados.mnemonico,
        codigo: dados.codigo,
        descricao: dados.descricao
      }))
    };
  }
}

module.exports = new QueryController();