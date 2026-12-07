import { describe, it, expect } from 'vitest';
import { interpretarBaseImportacao, parseNumeroBR } from '../importador-base';

describe('Motor de Importacao de Base', () => {
  it('interpreta tabela colada do Excel (TSV) com moedas BR e agrupa socios por CNPJ', () => {
    const tsv = [
      'Nome Completo\tEmpresa\tCNPJ\tWhatsApp\tE-mail\tFaturamento\tGIANTS',
      'Ana Souza\tAlpha Ltda\t12.345.678/0001-99\t(11) 99999-1111\tana@alpha.com\tR$ 2.500.000,00\tSim',
      'Bruno Souza\tAlpha Ltda\t12.345.678/0001-99\t(11) 99999-2222\tbruno@alpha.com\tR$ 2.500.000,00\tNão',
      'Linha Invalida Sem Nome\t\t\t\t\t\t'
    ].join('\n');

    const res = interpretarBaseImportacao(tsv);

    expect(res.resumo.validos).toBe(2);
    expect(res.resumo.invalidos).toBe(1);
    expect(res.resumo.empresasUnicas).toBe(1);
    expect(res.resumo.sociosAgrupados).toBe(2);
    expect(res.resumo.giants).toBe(1);
    expect(res.registros[0].cnpj).toBe('12345678000199');
    expect(res.registros[0].faturamento).toBe(2500000);
    expect(res.registros[0].membro_giants).toBe(true);
    expect(res.registros[1].membro_giants).toBe(false);
  });

  it('converte formatos numericos brasileiros com seguranca', () => {
    expect(parseNumeroBR('R$ 450.000,50')).toBe(450000.5);
    expect(parseNumeroBR('1.200.000')).toBe(1200000);
    expect(parseNumeroBR('')).toBeNull();
  });
});