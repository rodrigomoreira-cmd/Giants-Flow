import { describe, it, expect } from 'vitest';

const fmtBRL = (v) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);

const limparPrefixoCV = (txt) => String(txt || '').replace(/^\s*CV:\s*/i, '').trim();

const mapearLogAuditoria = (log) => ({
  tabela: log.tabela || log.table_name || '-',
  operacao: log.operacao || log.acao || log.action || log.operation || '-',
  registro: log.registro_id || log.record_id || log.entity_id || '-',
});

describe('Regras e Formatacoes do Sistema', () => {
  it('formata valores monetarios em BRL corretamente', () => {
    expect(fmtBRL(1000)).toContain('1.000,00');
    expect(fmtBRL(28878.21)).toContain('28.878,21');
    expect(fmtBRL(0)).toContain('0,00');
  });

  it('remove prefixo CV: duplicado sem alterar o restante do comprovante', () => {
    expect(limparPrefixoCV('CV: Cartão de Crédito: cv:4758854')).toBe('Cartão de Crédito: cv:4758854');
    expect(limparPrefixoCV('Pix: 445854')).toBe('Pix: 445854');
    expect(limparPrefixoCV('')).toBe('');
  });

  it('mapeia colunas de auditoria com fallbacks PT/EN', () => {
    expect(mapearLogAuditoria({ table_name: 'empresas', action: 'UPDATE', record_id: 99 })).toEqual({
      tabela: 'empresas',
      operacao: 'UPDATE',
      registro: 99,
    });
    expect(mapearLogAuditoria({})).toEqual({
      tabela: '-',
      operacao: '-',
      registro: '-',
    });
  });
});