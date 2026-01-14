const fs = require('fs').promises;
const path = require('path');
const csv = require('csv-parser');
const { Readable } = require('stream');

class DataLoader {
  constructor(dataPath) {
    this.dataPath = dataPath;
  }

  async loadCSV(filePath) {
    const results = [];
    const fileContent = await fs.readFile(filePath, 'utf-8');
    
    return new Promise((resolve, reject) => {
      Readable.from(fileContent)
        .pipe(csv())
        .on('data', (data) => results.push(data))
        .on('end', () => resolve(results))
        .on('error', reject);
    });
  }

  async loadDimensoes() {
    const dimensoes = await this.loadCSV(path.join(this.dataPath, 'dimensoes.csv'));
    return dimensoes.reduce((acc, row) => {
      acc[row.descricao] = row.nome_coluna;
      return acc;
    }, {});
  }

  async loadValores() {
    const valores = await this.loadCSV(path.join(this.dataPath, 'valores.csv'));
    return valores.reduce((acc, row) => {
      acc[row.descricao] = row.nome_coluna;
      return acc;
    }, {});
  }

  async loadFilterData() {
    const filterFiles = await fs.readdir(path.join(this.dataPath, 'filtros'));
    const filterData = {};
    
    for (const file of filterFiles) {
      if (file.endsWith('.csv')) {
        const entidade = path.basename(file, '.csv');
        const data = await this.loadCSV(path.join(this.dataPath, 'filtros', file));
        filterData[entidade] = data;
      }
    }
    
    return filterData;
  }
}

module.exports = DataLoader;