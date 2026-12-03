import { describe, it, expect } from 'vitest';
import { gerarChaveEmpresa, isMembroGiants, participaAlmoco } from '../empresa-engine';
import { calcularResumoProposta } from '../proposta-engine';
import { consolidarWarRoom } from '../warroom-engine';

describe('Motores de Domínio Giants Flow V2', () => {
  it('agrupa sócios pelo mesmo CNPJ e isola membros GIANTS', () => {
    const socio1 = { id: 10, empresa: 'Acme Ltda', cnpj: '12.345.678/0001-99', membro_giants: false };
    const socio2 = { id: 11, empresa: 'ACME COMERCIO', cnpj: '12345678000199', membro_giants: false };
    const giant = { id: 12, empresa: 'Acme Ltda', cnpj: '12.345.678/0001-99', membro_giants: true };

    expect(gerarChaveEmpresa(socio1)).toBe('cnpj:12345678000199');
    expect(gerarChaveEmpresa(socio2)).toBe('cnpj:12345678000199');
    expect(gerarChaveEmpresa(giant)).toBe('giants:id:12');
    expect(isMembroGiants(giant)).toBe(true);
    expect(participaAlmoco({ almoco_pago: true })).toBe(true);
  });

  it('calcula proposta líquida, parcelas e alçada comercial', () => {
    const res = calcularResumoProposta({
      produtoNome: 'GIANTS Black',
      valorTabela: 50000,
      desconto: 5000,
      cashback: 2000,
      permuta: 3000,
      valorEntrada: 10000,
      quantidadeParcelas: 10
    });

    expect(res.categoria).toBe('GIANTS');
    expect(res.valorNegociado).toBe(45000);
    expect(res.valorLiquido).toBe(40000);
    expect(res.saldoRestante).toBe(30000);
    expect(res.valorParcela).toBe(3000);
    expect(res.exigeAlcadaComercial).toBe(true);
  });

  it('ignora cashback em propostas PAC e consolida KPIs do War Room', () => {
    const resPac = calcularResumoProposta({
      categoriaProduto: 'PAC',
      valorTabela: 20000,
      cashback: 5000,
      valorEntrada: 5000,
      quantidadeParcelas: 3
    });
    expect(resPac.cashbackEfetivo).toBe(0);
    expect(resPac.valorLiquido).toBe(20000);

    const warRoom = consolidarWarRoom({
      turmaId: 210,
      turma: { nome: 'Turma 210', data_inicio: '2026-12-03' },
      fichas: [
        {
          id: 1,
          turma_id: 210,
          empresa: 'Alpha Tech',
          cnpj: '11222333000181',
          nome_participante: 'João',
          almoco_pago: true,
          valor_almoco: 300,
          valor_negociado: 30000,
          dados_proposta_leve: {
            categoriaProduto: 'GIANTS',
            valorTabela: 30000,
            valorTotal: 30000,
            valorEntrada: 10000,
            socios: 2
          },
          status_aprovacao: 'aprovada'
        }
      ]
    });

    expect(warRoom.kpis.contratosFechados).toBe(1);
    expect(warRoom.kpis.pessoasFechadasTotal).toBe(2);
    expect(warRoom.kpis.caixa).toBe(10300);
    expect(warRoom.kpis.competencia).toBe(30000);
  });
});
