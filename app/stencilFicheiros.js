/** Stencil com a tua Foto: foto do cliente → contornos → placas em STL (app/stencilFoto.js tem a geometria). */
import { obterRetrato } from './quadroFicheiros.js';
import { construirStencil, planoStencil, normalizarStencil, guiaStencil } from './stencilFoto.js';
import { fatiasParaTriangulos } from './vetorGeom.js';
import { stlBinario } from './ficheiros3d.js';
import { glifoDe } from './bordadoFicheiros.js';

const MEIO = 32;                                  // quanto mais claro é o limite dos meios-tons, na escala da "quantidade de preto"
/** Pedidos ao retrato: o preto e, com duas cores, os meios-tons (mais claros e com menos detalhe). */
export function pedidosStencil(params = {}) {
  const base = { ...params, ocupa: planoStencil(params).ocupa, fundo: '', contorno: params.contorno ?? 0 }, preto = Math.max(-50, Math.min(50, Number(params.preto) || 0));
  if (normalizarStencil(params).cores !== 2) return [base];
  const escuro = Math.min(preto, 50 - MEIO);
  return [{ ...base, preto: escuro }, { ...base, preto: escuro + MEIO, detalhe: params.detalhe === 'Muito' ? 'Médio' : 'Pouco' }];
}
export async function obterRetratoStencil(caminho, params) {
  const { janela } = planoStencil(params), [a, b] = pedidosStencil(params);
  const v = await obterRetrato(caminho, a, janela);
  return b ? { ...v, meio: (await obterRetrato(caminho, b, janela)).aneis } : v;
}
export function ficheirosDoStencil(vetor, params, nomeBase = 'stencil') {
  const r = construirStencil(vetor, params, glifoDe(params?.fonte));
  const nomes = r.placas.length === 1 ? [nomeBase] : [`${nomeBase}_1_primeira_cor`, `${nomeBase}_2_segunda_cor`];
  return [...r.placas.map((q, i) => ({ name: `${nomes[i]}.stl`, buffer: stlBinario(fatiasParaTriangulos(q.fatias), nomes[i]) })), { name: 'LEIA-ME.txt', buffer: Buffer.from(guiaStencil(r), 'utf8') }];
}
export const ficheirosStencil = async (caminho, params) => ficheirosDoStencil(await obterRetratoStencil(caminho, params), params);
