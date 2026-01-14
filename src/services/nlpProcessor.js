class NLPProcessor {
  constructor(dimensoes, valores) {
    this.dimensoes = dimensoes;
    this.valores = valores;
    this.termCache = new Map();
    this.normalizedDimensoes = this.normalizeDictionary(dimensoes);
    this.normalizedValores = this.normalizeDictionary(valores);
  }

  normalizeDictionary(dict) {
    const normalized = {};
    for (const [key, value] of Object.entries(dict)) {
      normalized[key.toLowerCase()] = value;
    }
    return normalized;
  }

  extractEntities(query) {
    const cacheKey = `entities_${query.toLowerCase()}`;
    if (this.termCache.has(cacheKey)) {
      return this.termCache.get(cacheKey);
    }
    
    const entities = [];
    const queryLower = query.toLowerCase();
    const cleanQuery = queryLower.replace(/[.,!?;:]/g, ' ');
    const words = cleanQuery.split(/\s+/);
    
    const groupingWords = ['por', 'agrupado por', 'agrupar por', 'separado por', 'dividido por'];
    
    let groupingStart = -1;
    for (let i = 0; i < words.length; i++) {
      if (groupingWords.includes(words[i]) || 
          (i < words.length - 1 && groupingWords.includes(`${words[i]} ${words[i + 1]}`))) {
        groupingStart = i;
        break;
      }
    }
    
    if (groupingStart !== -1) {
      const searchText = words.slice(groupingStart).join(' ');
      
      for (const [descricao, nomeColuna] of Object.entries(this.normalizedDimensoes)) {
        if (searchText.includes(descricao)) {
          if (!entities.some(e => e.coluna === nomeColuna)) {
            entities.push({
              descricao: this.getOriginalKey(descricao, this.dimensoes),
              coluna: nomeColuna,
              confidence: 1.0
            });
          }
        }
        
        const synonyms = this.getSynonyms(descricao);
        for (const synonym of synonyms) {
          if (searchText.includes(synonym) && 
              !entities.some(e => e.coluna === nomeColuna)) {
            entities.push({
              descricao: this.getOriginalKey(descricao, this.dimensoes),
              coluna: nomeColuna,
              confidence: 0.9,
              matched_synonym: synonym
            });
            break;
          }
        }
      }
      
      this.extractEntitiesFromPattern(searchText, entities);
    }
    
    if (entities.length === 0) {
      this.extractEntitiesFromFullQuery(queryLower, entities);
    }
    
    const uniqueEntities = [];
    const seenColumns = new Set();
    
    for (const entity of entities) {
      if (!seenColumns.has(entity.coluna)) {
        seenColumns.add(entity.coluna);
        uniqueEntities.push(entity);
      }
    }
    
    uniqueEntities.sort((a, b) => b.confidence - a.confidence);
    
    this.termCache.set(cacheKey, uniqueEntities);
    return uniqueEntities;
  }

  extractEntitiesFromFullQuery(queryLower, entities) {
    for (const [descricao, nomeColuna] of Object.entries(this.normalizedDimensoes)) {
      const regex = new RegExp(`\\b${descricao}\\b`, 'i');
      if (regex.test(queryLower)) {
        entities.push({
          descricao: this.getOriginalKey(descricao, this.dimensoes),
          coluna: nomeColuna,
          confidence: 0.8
        });
      }
    }
  }

  extractEntitiesFromPattern(text, entities) {
    const andPattern = /([^,]+)\s+e\s+([^,]+)/;
    const match = text.match(andPattern);
    
    if (match) {
      const terms = match[0].split(/\s+e\s+|\s*,\s*/);
      
      for (const term of terms) {
        const trimmedTerm = term.trim();
        
        for (const [descricao, nomeColuna] of Object.entries(this.normalizedDimensoes)) {
          if (descricao === trimmedTerm.toLowerCase() || 
              this.getSynonyms(descricao).includes(trimmedTerm.toLowerCase())) {
            
            if (!entities.some(e => e.coluna === nomeColuna)) {
              entities.push({
                descricao: this.getOriginalKey(descricao, this.dimensoes),
                coluna: nomeColuna,
                confidence: 0.95,
                matched_pattern: 'and_pattern'
              });
            }
          }
        }
      }
    }
  }

  extractValues(query) {
    const cacheKey = `values_${query.toLowerCase()}`;
    if (this.termCache.has(cacheKey)) {
      return this.termCache.get(cacheKey);
    }
    
    const values = [];
    const queryLower = query.toLowerCase();
    const cleanQuery = queryLower.replace(/[.,!?;:]/g, ' ');
    
    for (const [descricao, nomeColuna] of Object.entries(this.normalizedValores)) {
      if (cleanQuery.includes(descricao)) {
        values.push({
          descricao: this.getOriginalKey(descricao, this.valores),
          coluna: nomeColuna,
          operacao: this.detectOperation(queryLower, descricao),
          confidence: 1.0
        });
      }
      
      const valueSynonyms = this.getValueSynonyms(descricao);
      for (const synonym of valueSynonyms) {
        if (cleanQuery.includes(synonym) && 
            !values.some(v => v.coluna === nomeColuna)) {
          values.push({
            descricao: this.getOriginalKey(descricao, this.valores),
            coluna: nomeColuna,
            operacao: this.detectOperation(queryLower, synonym),
            confidence: 0.9,
            matched_synonym: synonym
          });
          break;
        }
      }
    }
    
    if (values.length === 0) {
      this.extractImplicitValues(queryLower, values);
    }
    
    const uniqueValues = [];
    const seenCombinations = new Set();
    
    for (const value of values) {
      const key = `${value.coluna}_${value.operacao}`;
      if (!seenCombinations.has(key)) {
        seenCombinations.add(key);
        uniqueValues.push(value);
      }
    }
    
    this.termCache.set(cacheKey, uniqueValues);
    return uniqueValues;
  }

  extractImplicitValues(queryLower, values) {
    const implicitMapping = {
      'despesas': ['despesas_pagas', 'despesas_empenhadas'],
      'gastos': ['despesas_pagas', 'despesas_empenhadas'],
      'valores': ['despesas_pagas', 'despesas_empenhadas'],
      'receitas': ['receitas_realizadas']
    };
    
    for (const [term, columns] of Object.entries(implicitMapping)) {
      if (queryLower.includes(term)) {
        for (const column of columns) {
          const columnEntry = Object.entries(this.normalizedValores)
            .find(([_, col]) => col === column);
          
          if (columnEntry) {
            values.push({
              descricao: this.getOriginalKey(columnEntry[0], this.valores),
              coluna: column,
              operacao: this.detectOperation(queryLower, term),
              confidence: 0.6,
              matched_implicit: term
            });
          }
        }
      }
    }
  }

  detectOperation(query, valueTerm) {
    const operationKeywords = {
      'SUM': ['soma', 'total', 'somar', 'somatório', 'soma de', 'total de'],
      'AVG': ['média', 'media', 'average', 'média de', 'media de'],
      'COUNT': ['contar', 'contagem', 'número', 'quantidade', 'contar o'],
      'MAX': ['máximo', 'maximo', 'maior', 'maior valor'],
      'MIN': ['mínimo', 'minimo', 'menor', 'menor valor']
    };
    
    for (const [operation, keywords] of Object.entries(operationKeywords)) {
      for (const keyword of keywords) {
        const pattern = new RegExp(`(${keyword}).{0,20}${valueTerm}|${valueTerm}.{0,20}(${keyword})`, 'i');
        if (pattern.test(query)) {
          return operation;
        }
      }
    }
    
    if (query.includes('quantos') || query.includes('quantas') || query.includes('contar')) {
      return 'COUNT';
    }
    
    return 'SUM';
  }

  extractFilters(query, filterData) {
    const cacheKey = `filters_${query.toLowerCase()}_${JSON.stringify(filterData).substring(0, 100)}`;
    if (this.termCache.has(cacheKey)) {
      return this.termCache.get(cacheKey);
    }
    
    const filters = [];
    const queryLower = query.toLowerCase();
    const queryOriginal = query;
    const queryNoAccent = queryLower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    
    console.log(`🔍 Buscando filtros em: "${query}"`);
    
    for (const [entidade, dadosFiltro] of Object.entries(filterData)) {
      if (entidade === 'unidade_gestora') {
        console.log(`   Analisando ${dadosFiltro.length} unidades gestoras...`);
      }
      
      for (const item of dadosFiltro) {
        const searchResults = [];
        
        if (item.codigo) {
          const codigoStr = item.codigo.toString();
          
          if (queryLower.includes(codigoStr.toLowerCase())) {
            searchResults.push({
              type: 'codigo_exato',
              term: codigoStr,
              confidence: 1.0
            });
          }
          
          const codigoRegex = new RegExp(`\\b${codigoStr}\\b`);
          if (codigoRegex.test(query)) {
            searchResults.push({
              type: 'codigo_isolado',
              term: codigoStr,
              confidence: 1.0
            });
          }
        }
        
        if (item.mnemonico) {
          const mnemonicoUpper = item.mnemonico.toUpperCase();
          const mnemonicoLower = item.mnemonico.toLowerCase();
          const mnemonicoNoAccent = mnemonicoLower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          
          if (query.includes(mnemonicoUpper)) {
            searchResults.push({
              type: 'mnemonico_case_sensitive',
              term: mnemonicoUpper,
              confidence: 1.0
            });
          }
          
          if (queryLower.includes(mnemonicoLower)) {
            searchResults.push({
              type: 'mnemonico_case_insensitive',
              term: mnemonicoLower,
              confidence: 0.9
            });
          }
          
          if (queryNoAccent.includes(mnemonicoNoAccent)) {
            searchResults.push({
              type: 'mnemonico_sem_acentos',
              term: mnemonicoNoAccent,
              confidence: 0.8
            });
          }
          
          const mnemonicoRegex = new RegExp(`\\b${mnemonicoUpper}\\b`, 'i');
          if (mnemonicoRegex.test(query)) {
            searchResults.push({
              type: 'mnemonico_palavra_isolada',
              term: mnemonicoUpper,
              confidence: 1.0
            });
          }
        }
        
        if (item.descricao) {
          const descLower = item.descricao.toLowerCase();
          const descNoAccent = descLower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          
          if (queryLower.includes(descLower)) {
            searchResults.push({
              type: 'descricao_completa',
              term: descLower,
              confidence: 0.9
            });
          }
          
          if (queryNoAccent.includes(descNoAccent)) {
            searchResults.push({
              type: 'descricao_sem_acentos',
              term: descNoAccent,
              confidence: 0.8
            });
          }
        }
        
        if (searchResults.length > 0) {
          searchResults.sort((a, b) => b.confidence - a.confidence);
          const bestMatch = searchResults[0];
          
          filters.push({
            entidade: entidade,
            coluna: entidade,
            valor: item.codigo || item.descricao,
            operador: '=',
            matched_term: bestMatch.term,
            matched_type: bestMatch.type,
            confidence: bestMatch.confidence,
            debug_info: {
              item_codigo: item.codigo,
              item_mnemonico: item.mnemonico,
              item_descricao: item.descricao
            }
          });
          
          if (bestMatch.type.includes('mnemonico')) {
            console.log(`   ✅ Mnemônico encontrado: ${item.mnemonico} -> ${item.codigo}`);
          }
          
          break;
        }
      }
    }
    
    this.extractFiltersFromPatterns(queryLower, filters, filterData);
    
    const uniqueFilters = [];
    const seenFilters = new Set();
    
    filters.forEach(filter => {
      const key = `${filter.entidade}_${filter.valor}`;
      if (!seenFilters.has(key)) {
        seenFilters.add(key);
        uniqueFilters.push(filter);
      }
    });
    
    console.log(`🔍 Total de filtros encontrados: ${uniqueFilters.length}`);
    
    this.termCache.set(cacheKey, uniqueFilters);
    return uniqueFilters;
  }

  extractFiltersFromPatterns(query, filters, filterData) {
    const patterns = [
      { regex: /(?:na|no|em|da|do|de)\s+([^,.\s]+(?:\s+[^,.\s]+){0,4})/gi, prep: 'em' },
      { regex: /para\s+([^,.\s]+(?:\s+[^,.\s]+){0,4})/gi, prep: 'para' },
      { regex: /com\s+([^,.\s]+(?:\s+[^,.\s]+){0,4})/gi, prep: 'com' },
      { regex: /secretaria\s+(?:de|do|da)?\s*([^,.\s]+(?:\s+[^,.\s]+){0,3})/gi, prep: 'secretaria' }
    ];
    
    for (const pattern of patterns) {
      const matches = [...query.matchAll(pattern.regex)];
      for (const match of matches) {
        const possibleFilter = match[1].trim();
        const foundInFilterData = this.findInFilterData(possibleFilter, filterData);
        
        if (foundInFilterData) {
          const { entidade, valor } = foundInFilterData;
          
          if (!filters.some(f => f.entidade === entidade && f.valor === valor)) {
            filters.push({
              entidade: entidade,
              coluna: entidade,
              valor: valor,
              operador: '=',
              matched_term: possibleFilter,
              matched_pattern: pattern.prep,
              matched_type: 'pattern_match',
              confidence: 0.8
            });
          }
        }
      }
    }
  }

  findInFilterData(term, filterData) {
  const termLower = term.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  
  for (const [entidade, dados] of Object.entries(filterData)) {
    for (const item of dados) {
      // 1. PRIORIDADE: Verificação exata de código
      // Isso evita que o número seja quebrado em outras categorias
      if (item.codigo && item.codigo.toString() === term.trim()) {
        return { entidade, valor: item.codigo };
      }

      // 2. Busca por Mnemônico (Apenas se não for um código numérico puro)
      if (item.mnemonico && isNaN(term)) {
        const mnemonicoLower = item.mnemonico.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (mnemonicoLower === termLower) { // Mudado de .includes para comparação exata
          return { entidade, valor: item.codigo || item.descricao };
        }
      }
      
      // 3. Busca por Descrição (Apenas se não for um código numérico puro)
      if (item.descricao && isNaN(term)) {
        const descLower = item.descricao.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (descLower === termLower) { // Mudado de .includes para comparação exata
          return { entidade, valor: item.codigo || item.descricao };
        }
      }
    }
  }
  return null;
}

  getOriginalKey(normalizedKey, dictionary) {
    for (const [key, value] of Object.entries(dictionary)) {
      if (key.toLowerCase() === normalizedKey) {
        return key;
      }
    }
    return normalizedKey;
  }

  getSynonyms(term) {
    const synonymsMap = {
      'fonte': ['fonte de recurso', 'recurso', 'fontes'],
      'ação': ['acao', 'programa', 'ações', 'programas'],
      'orgão': ['orgao', 'unidade', 'secretaria', 'órgão', 'orgãos'],
      'função': ['funcao', 'area', 'funções'],
      'subfunção': ['subfuncao', 'subfunções'],
      'categoria': ['categoria econômica', 'categorias'],
      'grupo': ['grupo de despesa', 'grupos'],
      'modalidade': ['modalidade de aplicação', 'modalidades'],
      'unidade gestora': ['unidade', 'ug', 'unidades'],
      'secretaria': ['secretarias', 'pasta']
    };
    
    return synonymsMap[term] || [];
  }

  getValueSynonyms(term) {
    const synonymsMap = {
      'despesas pagas': ['pagamentos', 'pagas', 'despesas pagas'],
      'despesas empenhadas': ['empenhos', 'empenhadas', 'despesas empenhadas'],
      'despesas liquidadas': ['liquidações', 'liquidadas', 'despesas liquidadas'],
      'despesas fixadas': ['fixações', 'fixadas', 'despesas fixadas']
    };
    
    return synonymsMap[term] || [];
  }

  

  escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  clearCache() {
    this.termCache.clear();
  }

  debugFilterSearch(query, filterData) {
    console.log('\n🔍 DEBUG AVANÇADO - Busca de Filtros:');
    console.log('Query original:', query);
    console.log('Query lowercase:', query.toLowerCase());
    
    const filters = this.extractFilters(query, filterData);
    
    console.log('\n🎯 Filtros encontrados:');
    if (filters.length === 0) {
      console.log('   Nenhum filtro encontrado');
    } else {
      filters.forEach((f, i) => {
        console.log(`   ${i + 1}. ${f.entidade} = ${f.valor}`);
        console.log(`      Tipo: ${f.matched_type}`);
        console.log(`      Termo: ${f.matched_term}`);
        console.log(`      Confiança: ${f.confidence}`);
        if (f.debug_info) {
          console.log(`      Código: ${f.debug_info.item_codigo}`);
          console.log(`      Mnemônico: ${f.debug_info.item_mnemonico}`);
          console.log(`      Descrição: ${f.debug_info.item_descricao}`);
        }
      });
    }
    
    console.log('\n📋 Dados de filtro disponíveis (unidade_gestora):');
    if (filterData.unidade_gestora) {
      filterData.unidade_gestora.forEach(item => {
        console.log(`   - ${item.mnemonico || item.codigo}: ${item.descricao}`);
      });
    }
    
    return filters;
  }
}

// CORREÇÃO: Exportar a classe corretamente
module.exports = NLPProcessor;