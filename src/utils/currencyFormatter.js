/**
 * Utilitário para formatação de valores monetários no padrão brasileiro
 */
class CurrencyFormatter {
  /**
   * Formata um número como moeda brasileira (R$)
   * @param {number|string} value - Valor a ser formatado
   * @returns {string} Valor formatado como "R$ 1.234.567,89"
   */
  static formatBRL(value) {
    // Se for null/undefined/NaN, retorna R$ 0,00
    if (value == null || value === '' || isNaN(value)) {
      return 'R$ 0,00';
    }
    
    // Converte para número (trata vírgula como separador decimal)
    const numberValue = typeof value === 'string' 
      ? parseFloat(value.replace(/\./g, '').replace(',', '.'))
      : Number(value);
    
    // Formatação usando Intl.NumberFormat (mais confiável)
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(numberValue);
  }

  /**
   * Formata os resultados da consulta, adicionando versões formatadas dos valores
   * @param {Array} results - Resultados do banco de dados
   * @param {Array} valuesConfig - Configuração dos valores extraídos (do NLP)
   * @returns {Array} Resultados com colunas formatadas adicionadas
   */
  static formatQueryResults(results, valuesConfig) {
    if (!Array.isArray(results) || !Array.isArray(valuesConfig)) {
      return results;
    }
    
    return results.map(row => {
      const formattedRow = { ...row };
      
      // Para cada valor monetário identificado na consulta
      valuesConfig.forEach(value => {
        const operation = value.operacao.toLowerCase();
        const originalKey = `${value.coluna}_${operation}`;
        
        // Se a coluna existe no resultado
        if (formattedRow[originalKey] !== undefined) {
          const formattedKey = `${originalKey}_formatado`;
          formattedRow[formattedKey] = this.formatBRL(formattedRow[originalKey]);
          
          // Mantém o valor numérico original para referência
          // Não modificamos o valor original, só adicionamos uma nova coluna formatada
        }
      });
      
      return formattedRow;
    });
  }

  /**
   * Calcula totais gerais e os formata
   * @param {Array} results - Resultados do banco
   * @param {Array} valuesConfig - Configuração dos valores
   * @returns {Object} Objeto com totais formatados
   */
  static calculateFormattedTotals(results, valuesConfig) {
    const totals = {};
    
    valuesConfig.forEach(value => {
      if (value.operacao === 'SUM') {
        const key = `${value.coluna}_sum`;
        let total = 0;
        
        // Soma todos os valores desta coluna
        results.forEach(row => {
          if (row[key] !== undefined && row[key] !== null) {
            total += parseFloat(row[key]) || 0;
          }
        });
        
        // Adiciona tanto o valor numérico quanto o formatado
        totals[`total_${key}`] = total;
        totals[`total_${key}_formatado`] = this.formatBRL(total);
      }
    });
    
    return totals;
  }
}

module.exports = CurrencyFormatter;