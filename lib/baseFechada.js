// "Fundo todo fechado" (buracos_base) nos porta-chaves com imagem: a base tapa TODOS os buracos do
// meio da imagem — os que ela já tem (o miolo de um anel) e os que se formam quando a margem junta
// partes soltas da imagem (p.ex. um logótipo feito de peças separadas). O OpenSCAD 2021 não tem
// fill(), por isso a silhueta cheia da imagem é calculada aqui, com Clipper, depois do logótipo
// (lib/logo.js) e passa para o .scad como <prefixo>_base_pts / <prefixo>_base_paths:
//   cheia = preencher( offset(offset(imagem, R), −R) ),  R = margem + 1,5  (0 + 1,5 "Sem contorno")
// O .scad usa-a em vez da imagem na forma da base (imagem_cheia2d) e junta-lhe o texto fechado.
// A pré-visualização (frontend, lib/portaChavesExtra.ts → imagemCheia) faz o mesmo.
//
// Só corre para designs com a marca
//   "base_fechada": { "prefixos": ["img", "verso"], "sem_contorno": "Sem contorno (só a imagem)" }
import ClipperLib from 'clipper-lib';
import { paraScad } from './logo.js';

const C = ClipperLib;
const ESC = 1000;
export const VALOR_FECHADO = 'Fundo todo fechado';

const num = (v, d) => (v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
const lim = (v, a, b) => Math.max(a, Math.min(b, v));

function executar(tipo, a, fill) {
  const c = new C.Clipper();
  c.AddPaths(a, C.PolyType.ptSubject, true);
  const out = new C.Paths();
  c.Execute(tipo, out, fill, fill);
  return out;
}
function offset(paths, mm) {
  if (!paths.length) return [];
  const co = new C.ClipperOffset(2, 0.02 * ESC);
  co.AddPaths(paths, C.JoinType.jtRound, C.EndType.etClosedPolygon);
  const out = new C.Paths();
  co.Execute(out, mm * ESC);
  return out;
}

/** Silhueta cheia (sem buracos) de uma região já orientada (exteriores positivos). */
export function imagemCheia(regiao, R) {
  const fechada = offset(offset(regiao, R), -R);
  return executar(C.ClipType.ctUnion, fechada.filter(p => C.Clipper.Area(p) > 0), C.PolyFillType.pftNonZero);
}

export function aplicarBaseFechada(generationSchema, params) {
  const cfg = generationSchema?.base_fechada;
  if (!cfg || !params) return params;
  const fechado = String(params[cfg.param || 'buracos_base'] ?? '') === VALOR_FECHADO;
  const semCont = !!cfg.sem_contorno && String(params.forma ?? '') === cfg.sem_contorno;
  const R = (semCont ? 0 : lim(num(params.margem, 2.5), 0.8, 8)) + 1.5;
  for (const pre of Array.isArray(cfg.prefixos) ? cfg.prefixos : ['img']) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(pre))) continue;
    params[`${pre}_base_pts`] = [];
    params[`${pre}_base_paths`] = [];
    const pts = params[`${pre}_pts`];
    if (!fechado || !Array.isArray(pts) || pts.length < 3) continue;
    const idx = Array.isArray(params[`${pre}_paths`]) && params[`${pre}_paths`].length ? params[`${pre}_paths`] : [pts.map((_, i) => i)];
    const aneis = idx.map(ix => ix.map(i => ({ X: Math.round(pts[i][0] * ESC), Y: Math.round(pts[i][1] * ESC) })));
    // os anéis do logótipo seguem a regra even-odd do polygon() do OpenSCAD
    const regiao = executar(C.ClipType.ctUnion, aneis, C.PolyFillType.pftEvenOdd);
    const { pts: bp, idx: bi } = paraScad(imagemCheia(regiao, R), 0.05 * ESC, 12000);
    if (bp.length >= 3) { params[`${pre}_base_pts`] = bp; params[`${pre}_base_paths`] = bi; }
  }
  return params;
}
