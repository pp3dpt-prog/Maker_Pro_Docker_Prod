/**
 * Ponto cruz (porta-chaves, etiquetas e molduras de parede), contas com letras (nomes e
 * candeeiros) e candeeiro modular (peças empilhadas) — partilhado TAL E QUAL entre o backend (Maker_Pro_Docker_Prod/app/bordadoContas.js)
 * e o browser (Maker_Pro_Frontend_Prod/lib/bordadoContas.js). Se mudares um, copia para o outro:
 * é isto que garante que a pré-visualização é a peça descarregada.
 *
 * gerarBordadoContas(gerador, params, glifo, { final, exemplo }) →
 *   { objetos: [{ id, partes: [{ id, nome, cor, fatias | tri }], mesa: [x, y], montado: { p, r } }], info, semAms }
 * Cada objeto está na posição de impressão (z = 0 na mesa); `mesa` espalha-os no prato e `montado`
 * (posição + rotação XYZ em radianos) é só para a pré-visualização. `glifo` vem de termoformagem.js.
 * As formas arredondadas são feitas em degraus de 0,2 mm (a altura de camada).
 */
import ClipperLib from 'clipper-lib';
import { fatiasParaTriangulos } from './vetorGeom.js';
import { textoParaPaths } from './termoformagem.js';

export const GERADOR_PONTO_CRUZ = 'ponto-cruz';
export const GERADOR_CONTAS = 'contas-letras';
export const GERADOR_CANDEEIRO = 'candeeiro-modular';
export const GERADORES_BORDADO = [GERADOR_PONTO_CRUZ, GERADOR_CONTAS, GERADOR_CANDEEIRO];
/** Gerador a partir dos params (o schema tem um parâmetro escondido `peca_pp3d`). */
export const geradorBordado = (p) => (GERADORES_BORDADO.includes(p?.peca_pp3d) ? p.peca_pp3d : null);

// ── utilitários ──
const C = ClipperLib, ESC = 1000, NZ = C.PolyFillType.pftNonZero, PI = Math.PI;
const num = (v, d, a, b) => { const n = v === '' || v === null || v === undefined ? NaN : Number(v); return Math.max(a, Math.min(b, Number.isFinite(n) ? n : d)); };
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
const P = (x, y) => ({ X: Math.round(x * ESC), Y: Math.round(y * ESC) });
const pol = (pts) => { const p = pts.map(([x, y]) => P(x, y)); return C.Clipper.Orientation(p) ? p : p.reverse(); };
const ret = (x0, y0, x1, y1) => pol([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const elipse = (cx, cy, a, b = a, rot = 0, n = 40) => pol(Array.from({ length: n }, (_, i) => { const t = (2 * PI * i) / n, x = a * Math.cos(t), y = b * Math.sin(t); return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]; }));
function op(tipo, a, b = []) {
  if (!a.length) return [];
  const c = new C.Clipper(), s = [];
  c.AddPaths(a, C.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b, C.PolyType.ptClip, true);
  c.Execute(tipo, s, NZ, NZ);
  return s;
}
const uni = (a) => op(C.ClipType.ctUnion, a);
const dif = (a, b) => (b.length ? op(C.ClipType.ctDifference, a, b) : a);
const inter = (a, b) => (b.length ? op(C.ClipType.ctIntersection, a, b) : []);
function off(paths, d, redondo = true) {
  if (!paths.length || Math.abs(d) < 1e-6) return paths;
  const o = new C.ClipperOffset(3, 0.02 * ESC), s = [];
  o.AddPaths(paths, redondo ? C.JoinType.jtRound : C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  o.Execute(s, d * ESC);
  return s;
}
/** Linha aberta com espessura. */
function traco(pts, larg) {
  const o = new C.ClipperOffset(2, 0.03 * ESC), s = [];
  o.AddPath(pts.map(([x, y]) => P(x, y)), C.JoinType.jtRound, C.EndType.etOpenRound);
  o.Execute(s, (larg / 2) * ESC);
  return s;
}
const semBuracos = (r) => uni(r.filter((p) => C.Clipper.Orientation(p)));
const mover = (r, dx, dy) => r.map((p) => p.map((q) => ({ X: q.X + Math.round(dx * ESC), Y: q.Y + Math.round(dy * ESC) })));
const espelharX = (r) => r.map((p) => p.map((q) => ({ X: -q.X, Y: q.Y })).reverse());
function bb(r) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of r) for (const q of p) { x0 = Math.min(x0, q.X); x1 = Math.max(x1, q.X); y0 = Math.min(y0, q.Y); y1 = Math.max(y1, q.Y); }
  return { x0: x0 / ESC, y0: y0 / ESC, x1: x1 / ESC, y1: y1 / ESC };
}
const retR = (w, h, r) => off([ret(-w / 2 + r, -h / 2 + r, w / 2 - r, h / 2 - r)], r);
/** y mais alto da região em x = 0. */
function topoEm0(r) { const b = bb(inter(r, [ret(-0.3, -1e3, 0.3, 1e3)])); return b.y1; }
/** Texto centrado (pela tinta) que cabe em larg × alt; tamanho máximo `tam`. */
function textoEm(txt, tam, larg, alt, glifo, final) {
  const t = String(txt ?? '').trim();
  if (!t || !glifo) return [];
  const r = textoParaPaths(t, 10, glifo, final);
  if (!r.length) return [];
  const b = bb(r), k = Math.min(tam / 10, larg / (b.x1 - b.x0), alt / (b.y1 - b.y0));
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  return r.map((p) => p.map((q) => ({ X: Math.round((q.X - cx * ESC) * k), Y: Math.round((q.Y - cy * ESC) * k) })));
}
export const semAmsBC = (p) => /^sem/i.test(String(p?.impressao ?? '').trim());

/** Espalha os objetos no prato (filas de até 240 mm). */
export function arrumar(objetos) {
  let x = 0, y = 0, fila = 0;
  for (const o of objetos) {
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const junta = (q) => { b.x0 = Math.min(b.x0, q.x0); b.y0 = Math.min(b.y0, q.y0); b.x1 = Math.max(b.x1, q.x1); b.y1 = Math.max(b.y1, q.y1); };
    for (const pt of o.partes) {
      for (const f of pt.fatias ?? []) if (f.regiao.length) junta(bb(f.regiao));
      if (pt.tri) for (let i = 0; i < pt.tri.length; i += 3) junta({ x0: pt.tri[i], x1: pt.tri[i], y0: pt.tri[i + 1], y1: pt.tri[i + 1] });
    }
    const w = b.x1 - b.x0, h = b.y1 - b.y0;
    if (x > 0 && x + w > 240) { x = 0; y += fila + 5; fila = 0; }
    o.mesa = [x - b.x0, y - b.y0];
    o.tamanho = [w, h];
    x += w + 5; fila = Math.max(fila, h);
  }
  return objetos;
}

// ═══════════════════════════ PONTO CRUZ ═══════════════════════════
const E_GRELHA = 1.2;
function furosGrelha(nx, ny, p) {
  const h = (p - Math.max(0.9, 0.42 * p)) / 2, out = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const x = (i - nx / 2) * p, y = (j - ny / 2) * p;
    out.push(ret(x - h, y - h, x + h, y + h));
  }
  return { furos: out, margem: h + 1.2 };
}
const comFuros = (ext, furos) => [...ext, ...furos.map((f) => f.slice().reverse())];

/** Exemplo de bordado (só na pré-visualização): um coração em cruzes. */
const CORACAO = ['0011000110', '0111101111', '1111111111', '1111111111', '1111111111', '0111111110', '0011111100', '0001111000', '0000110000'];
function exemploBordado(nx, ny, p) {
  const k = Math.max(1, Math.floor(Math.min(nx / 10, ny / 9))), larg = p * 0.42, out = [];
  const x0 = Math.floor((nx - 10 * k) / 2), y0 = Math.floor((ny - 9 * k) / 2);
  for (let j = 0; j < 9 * k; j++) for (let i = 0; i < 10 * k; i++) {
    if (CORACAO[8 - Math.floor(j / k)][Math.floor(i / k)] !== '1') continue;
    const x = (x0 + i - nx / 2) * p, y = (y0 + j - ny / 2) * p;
    if (x < (-nx / 2) * p - 1e-6 || y < (-ny / 2) * p - 1e-6) continue;
    out.push(...traco([[x, y], [x + p, y + p]], larg), ...traco([[x + p, y], [x, y + p]], larg));
  }
  return uni(out);
}

/** Contorno do porta-chaves, com espaço para um quadrado de meio-lado hx × hy. */
function formaPortaChaves(forma, hx, hy) {
  const nucleo = [ret(-hx, -hy, hx, hy)], h = Math.max(hx, hy);
  if (forma === 'Flor') {
    const n = 8, pet = Array.from({ length: n }, (_, i) => { const a = (2 * PI * i) / n; return elipse(1.24 * h * Math.cos(a), 1.24 * h * Math.sin(a), 0.5 * h, 0.44 * h, a, 48); });
    return semBuracos(uni([...nucleo, elipse(0, 0, 1.3 * h, 1.3 * h, 0, 96), ...pet]));
  }
  if (forma === 'Redonda') return uni([elipse(0, 0, Math.hypot(hx, hy) + 0.6, Math.hypot(hx, hy) + 0.6, 0, 120)]);
  if (forma === 'Coração') {
    // quadrado rodado a 45° (lado s) com um semicírculo em cada lado de cima; ponta arredondada no fim
    const FOLE = Math.min(hx, hy) * 0.16, h0 = h; hx -= FOLE / Math.SQRT2; hy -= FOLE / Math.SQRT2;
    const cor = (s, dy) => {
      const d = s * Math.SQRT1_2, q = d / 2, pts = [[0, dy - d]];
      for (let i = 0; i <= 40; i++) { const t = -PI / 4 + (PI * i) / 40; pts.push([q + (s / 2) * Math.cos(t), dy + q + (s / 2) * Math.sin(t)]); }
      for (let i = 0; i <= 40; i++) { const t = PI / 4 + (PI * i) / 40; pts.push([-q + (s / 2) * Math.cos(t), dy + q + (s / 2) * Math.sin(t)]); }
      return pol(pts);
    };
    const cabe = (s, dy) => { const c = cor(s, dy); for (let i = -4; i <= 4; i++) for (const [x, y] of [[(hx * i) / 4, hy], [(hx * i) / 4, -hy], [hx, (hy * i) / 4], [-hx, (hy * i) / 4]]) if (C.Clipper.PointInPolygon(P(x, y), c) === 0) return false; return true; };
    let melhor = null;
    for (let f = -0.6; f <= 0.61; f += 0.05) {
      let a = h, b = 5 * h;
      if (!cabe(b, f * h)) continue;
      for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (cabe(m, f * h)) b = m; else a = m; }
      if (!melhor || b < melhor[0]) melhor = [b, f * h];
    }
    return off([cor(...(melhor ?? [3 * h0, 0]))], FOLE);
  }
  if (forma === 'Gato') {
    const r = Math.min(hx, hy) * 0.45, corpo = retR(2 * hx + 3, 2 * hy + 3, r);
    const orelha = (s) => off([pol([[s * (hx - 0.5), hy * 0.4], [s * (hx + 0.2), hy + h * 0.62], [s * hx * 0.22, hy + 0.5]])], 1.2);
    return off(off(semBuracos(uni([...corpo, ...orelha(1), ...orelha(-1)])), -1.8), 1.8);
  }
  // Ondas: semicírculos à volta
  const W = hx + 0.6, H = hy + 0.6, bolas = [];
  const nX = Math.max(3, Math.round((2 * W) / 6)), nY = Math.max(3, Math.round((2 * H) / 6)), r = Math.max(W / nX, H / nY) * 1.08;
  for (let i = 0; i <= nX; i++) for (const y of [-H, H]) bolas.push(elipse(-W + (2 * W * i) / nX, y, r, r, 0, 36));
  for (let j = 1; j < nY; j++) for (const x of [-W, W]) bolas.push(elipse(x, -H + (2 * H * j) / nY, r, r, 0, 36));
  return semBuracos(uni([ret(-W, -H, W, H), ...bolas]));
}

function portaChaves(p, glifo, final, exemplo) {
  const nx = Math.round(num(p.pontos_largura, 10, 6, 24)), ny = Math.round(num(p.pontos_altura, 10, 6, 24)), ps = num(p.ponto_mm, 2.5, 2, 4);
  const folga = num(p.folga, 0.2, 0.05, 0.5), dz = final ? 0.2 : 0.3;
  const { furos, margem } = furosGrelha(nx, ny, ps);
  const gx = nx * ps + 2 * margem, gy = ny * ps + 2 * margem;
  const px = gx + 2 * folga, py = gy + 2 * folga;
  const FUNDO = 1.6, VAZIO = 1.4, zg = FUNDO + VAZIO, H = zg + E_GRELHA + 1;
  let cont = formaPortaChaves(String(p.forma ?? 'Flor'), px / 2 + 1.8, py / 2 + 1.8);
  const yt = topoEm0(cont), ya = yt + 2.2;
  cont = uni([...cont, elipse(0, ya, 4.8, 4.8, 0, 48), ret(-4.8, yt - 2.5, 4.8, ya)]);
  const argola = [elipse(0, ya, 2.3, 2.3, 0, 32)];
  cont = dif(cont, argola);
  const nerv = [];                                                   // nervuras que apertam a grelha
  for (const s of [-1, 1]) for (const f of [-0.28, 0.28]) nerv.push(elipse(s * (px / 2 + 0.9 - folga), f * py, 1, 1, 0, 24), elipse(f * px, s * (py / 2 + 0.9 - folga), 1, 1, 0, 24));
  const bolso = dif([ret(-px / 2, -py / 2, px / 2, py / 2)], nerv), vao = [ret(-gx / 2 + 1.1, -gy / 2 + 1.1, gx / 2 - 1.1, gy / 2 - 1.1)];
  const txt = espelharX(textoEm(p.texto, num(p.tamanho_texto, 7, 3, 14), gx * 0.98, gy * 0.8, glifo, final));
  const f = [];
  if (txt.length) f.push({ z0: 0, z1: 0.6, regiao: dif(cont, txt) }, { z0: 0.6, z1: FUNDO, regiao: cont });
  else f.push({ z0: 0, z1: FUNDO, regiao: cont });
  f.push({ z0: FUNDO, z1: zg, regiao: dif(cont, vao) });
  const RA = 1.4, zr = H - RA;                                        // bordo de cima arredondado
  f.push({ z0: zg, z1: Math.max(zg, zr), regiao: dif(cont, bolso) });
  for (let z = Math.max(zg, zr); z < H - 1e-6; z += dz) {
    const z1 = Math.min(H, z + dz), t = ((z + z1) / 2 - zr) / RA;
    f.push({ z0: z, z1, regiao: dif(off(cont, -RA * (1 - Math.sqrt(Math.max(0, 1 - t * t))) * 0.9), bolso) });
  }
  const objs = [
    { id: 'moldura', partes: [{ id: 'moldura', nome: 'Porta-chaves', cor: hex(p.cor_moldura, '#F472B6'), fatias: f }], montado: { p: [0, 0, 0], r: [0, 0, 0] } },
    { id: 'grelha', partes: [{ id: 'grelha', nome: 'Grelha para bordar', cor: hex(p.cor_grelha, '#FFFFFF'), fatias: [{ z0: 0, z1: E_GRELHA, regiao: comFuros([ret(-gx / 2, -gy / 2, gx / 2, gy / 2)], furos) }] }], montado: { p: [0, 0, zg], r: [0, 0, 0] } },
  ];
  if (exemplo) objs[1].exemplo = { z0: E_GRELHA, z1: E_GRELHA + 0.5, regiao: exemploBordado(nx, ny, ps) };
  const b = bb(cont);
  return { objetos: objs, info: { texto: `${nx} × ${ny} pontos · ${(b.x1 - b.x0).toFixed(0)} × ${(b.y1 - b.y0).toFixed(0)} mm · grelha ${gx.toFixed(1).replace('.', ',')} × ${gy.toFixed(1).replace('.', ',')} mm`, largura: b.x1 - b.x0, altura: b.y1 - b.y0 } };
}

function etiqueta(p, glifo, final, exemplo) {
  const nx = Math.round(num(p.pontos_largura, 14, 6, 40)), ny = Math.round(num(p.pontos_altura, 16, 6, 40)), ps = num(p.ponto_mm, 2.5, 2, 4);
  const { furos, margem } = furosGrelha(nx, ny, ps);
  const gx = nx * ps + 2 * margem, gy = ny * ps + 2 * margem, E = num(p.espessura, 1.6, 1, 3), REL = 0.6;
  const temTexto = String(p.texto ?? '').trim() !== '' && !!glifo, hTxt = temTexto ? num(p.tamanho_texto, 7, 3, 14) * 1.25 + 2 : 0;
  const w = gx + 6, yB = -gy / 2 - 3 - hTxt, yT = gy / 2 + 12.5, hw = w / 2, cy = (yB + yT) / 2, h = yT - yB, forma = String(p.forma ?? 'Clássica');
  let c;
  if (forma === 'Arco') c = uni([ret(-hw, yB, hw, gy / 2 + 2), ...inter([elipse(0, gy / 2 + 2, hw, Math.min(hw, 16), 0, 120)], [ret(-hw, gy / 2, hw, 1e3)])]);
  else if (forma === 'Ondas') {
    const nX = Math.max(4, Math.round(w / 7)), nY = Math.max(4, Math.round(h / 7)), r = Math.max(w / nX, h / nY) * 0.54, bolas = [];
    for (let i = 0; i <= nX; i++) for (const y of [yB, yT]) bolas.push(elipse(-hw + (w * i) / nX, y, r, r, 0, 32));
    for (let j = 1; j < nY; j++) for (const x of [-hw, hw]) bolas.push(elipse(x, yB + (h * j) / nY, r, r, 0, 32));
    c = semBuracos(uni([ret(-hw, yB, hw, yT), ...bolas]));
  } else if (forma === 'Bilhete') c = dif([ret(-hw - 1.5, yB - 1.5, hw + 1.5, yT)], [[-1, yB - 1.5], [1, yB - 1.5], [-1, yT], [1, yT]].map(([s, y]) => elipse(s * (hw + 1.5), y, 4.5, 4.5, 0, 48)));
  else { const k = Math.min(9, hw * 0.4); c = off([pol([[-hw + 1, yB + 1], [hw - 1, yB + 1], [hw - 1, yT - k], [hw - k, yT - 1], [-hw + k, yT - 1], [-hw + 1, yT - k]])], 1); }
  const yf = yT - 6, furo = [elipse(0, yf, 2.4, 2.4, 0, 36)];
  const corpo = dif(c, furo);
  const rebordo = p.rebordo === false || p.rebordo === 0 || p.rebordo === '0' || p.rebordo === 'false' ? [] : dif(off(c, -0.6), off(c, -1.7));
  const aro = rebordo.length ? dif([elipse(0, yf, 4, 4, 0, 40)], furo) : [];
  const txt = temTexto ? mover(textoEm(p.texto, num(p.tamanho_texto, 7, 3, 14), w - 7, hTxt - 1.6, glifo, final), 0, yB + 2.4 + (hTxt - 1.6) / 2) : [];
  const area = [ret(-gx / 2, -gy / 2, gx / 2, gy / 2)];               // o relevo nunca tapa a grelha
  const relevo = dif(uni([...rebordo, ...aro, ...txt]), area);
  const partes = [{ id: 'etiqueta', nome: 'Etiqueta', cor: hex(p.cor_moldura, '#FFFFFF'), fatias: [{ z0: 0, z1: E, regiao: comFuros(corpo, furos) }] }];
  if (relevo.length) partes.push({ id: 'relevo', nome: 'Texto e rebordo', cor: hex(p.cor_relevo, '#DC2626'), fatias: [{ z0: E, z1: E + REL, regiao: relevo }] });
  const o = { id: 'etiqueta', partes, montado: { p: [0, -cy, 0], r: [0, 0, 0] } };
  if (exemplo) o.exemplo = { z0: E, z1: E + 0.5, regiao: exemploBordado(nx, ny, ps) };
  const b = bb(c);
  return { objetos: [o], info: { texto: `${nx} × ${ny} pontos · ${(b.x1 - b.x0).toFixed(0)} × ${(b.y1 - b.y0).toFixed(0)} mm`, largura: b.x1 - b.x0, altura: b.y1 - b.y0, trocaZ: E } };
}

// ── floreados em relevo ──
// Cada elemento é { cor, forma(k): região à escala k (0–1) em torno do seu centro, z0, h, sulco? }:
// à altura z a escala é a de uma cúpula. O sulco (nervura da folha, espiral da rosa) abre-se por cima.
const cupula = (t) => Math.sqrt(Math.max(0, 1 - t * t));
function petala(cx, cy, r0, comp, larg, ang, z0, h, cor = 'flores') {
  const c = Math.cos(ang), s = Math.sin(ang), mx = cx + (r0 + comp / 2) * c, my = cy + (r0 + comp / 2) * s;
  return { cor, z0, h, forma: (k) => [elipse(mx, my, (comp / 2) * (0.35 + 0.65 * k), (larg / 2) * k, ang, 28)] };
}
const botao = (cx, cy, r, z0, h, cor = 'miolos') => ({ cor, z0, h, forma: (k) => [elipse(cx, cy, r * k, r * k, 0, 32)] });
function folha(cx, cy, comp, ang, h = 1.8) {
  const c = Math.cos(ang), s = Math.sin(ang), n = 14, larg = comp * 0.42;
  const cont = (k) => { const pts = []; for (let l = 1; l >= -1; l -= 2) for (let i = 0; i <= n; i++) { const t = l > 0 ? i / n : 1 - i / n, x = comp * (0.5 + (t - 0.5) * (0.5 + 0.5 * k)), y = l * (larg / 2) * k * Math.sin(PI * t ** 0.85); pts.push([cx + x * c - y * s, cy + x * s + y * c]); } return [pol(pts)]; };
  return { cor: 'folhas', z0: 0, h, forma: cont, sulco: { de: 0.45, reg: traco([[cx + comp * 0.12 * c, cy + comp * 0.12 * s], [cx + comp * 0.86 * c, cy + comp * 0.86 * s]], Math.max(0.5, comp * 0.045)) } };
}
function flor(estilo, cx, cy, R, rot) {
  const out = [], h = Math.max(1.4, Math.min(3, R * 0.2));
  if (estilo === 'Margaridas') {
    for (let i = 0; i < 11; i++) out.push(petala(cx, cy, R * 0.2, R * 0.8, R * 0.42, rot + (2 * PI * i) / 11, 0, h));
    out.push(botao(cx, cy, R * 0.3, 0, h * 1.75));
  } else if (estilo === 'Rosas') {
    for (let i = 0; i < 6; i++) out.push(petala(cx, cy, R * 0.18, R * 0.82, R * 0.86, rot + (2 * PI * i) / 6, 0, h));
    for (let i = 0; i < 5; i++) out.push(petala(cx, cy, R * 0.05, R * 0.66, R * 0.66, rot + 0.4 + (2 * PI * i) / 5, 0, h * 1.5));
    const esp = []; for (let i = 0; i <= 60; i++) { const t = i / 60, a = rot + t * 4.2 * PI, r = R * 0.42 * t; esp.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    out.push({ ...botao(cx, cy, R * 0.44, 0, h * 2.1, 'flores'), sulco: { de: 0.55, reg: traco(esp, Math.max(0.5, R * 0.055)) } });
  } else {
    for (let i = 0; i < 5; i++) out.push(petala(cx, cy, R * 0.12, R * 0.88, R * 0.78, rot + (2 * PI * i) / 5, 0, h));
    for (let i = 0; i < 5; i++) out.push(petala(cx, cy, R * 0.1, R * 0.5, R * 0.42, rot + PI / 5 + (2 * PI * i) / 5, 0, h * 1.5));
    out.push(botao(cx, cy, R * 0.17, 0, h * 1.95));
  }
  return out;
}
function floreados(estilo, wi, hi, b) {
  const el = [], mx = wi / 2 + b / 2, my = hi / 2 + b / 2, soFolhas = estilo === 'Folhagem';
  const Rc = b * 0.6, Rm = b * 0.4, Rp = b * 0.24;
  // cantos
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const cx = sx * mx, cy = sy * my, a = Math.atan2(sy, sx);
    if (soFolhas) {
      for (const d of [-1.9, -1.1, -0.35, 0.35, 1.1, 1.9]) el.push(folha(cx, cy, b * (Math.abs(d) > 1.5 ? 0.78 : 0.66), a + d, 2.2));
      for (let i = 0; i < 3; i++) el.push(botao(cx + b * 0.13 * Math.cos(a + (2 * PI * i) / 3), cy + b * 0.13 * Math.sin(a + (2 * PI * i) / 3), b * 0.1, 0, 3.4));
    } else {
      for (const d of [2.15, -2.15, 1.55, -1.55]) el.push(folha(cx + Rc * 0.45 * Math.cos(a + d), cy + Rc * 0.45 * Math.sin(a + d), Rc * (Math.abs(d) > 2 ? 1.05 : 0.85), a + d, 1.8));
      el.push(...flor(estilo, cx, cy, Rc, a));
    }
  }
  // lados: ramo ondulado, folhas alternadas e flores
  for (const [comp, dir, ox, oy] of [[wi + b, 0, 0, my], [wi + b, PI, 0, -my], [hi + b, PI / 2, -mx, 0], [hi + b, -PI / 2, mx, 0]]) {
    const L = comp - 2 * Rc * 0.8, c = Math.cos(dir), s = Math.sin(dir), am = b * 0.12;
    const nOnda = Math.max(2, 2 * Math.round(L / (b * 2.6)));
    const pt = (t) => { const u = (t - 0.5) * L, v = am * Math.sin(nOnda * PI * t); return [ox + u * c - v * s, oy + u * s + v * c]; };
    const linha = Array.from({ length: 61 }, (_, i) => pt(i / 60));
    const reg = traco(linha, Math.max(1.2, b * 0.055)), fino = traco(linha, 0.7);
    el.push({ cor: 'folhas', z0: 0, h: 1.2, forma: (k) => (k > 0.6 ? reg : fino) });
    const flores = soFolhas ? [] : L > b * 5.5 ? [[0.5, Rm], [0.22, Rp], [0.78, Rp]] : L > b * 1.6 ? [[0.5, Rm]] : [];
    const nF = Math.max(2, Math.round(L / (b * 0.42)));
    for (let i = 0; i < nF; i++) {
      const t = (i + 0.5) / nF, [x, y] = pt(t);
      if (flores.some(([tf, r]) => Math.abs(t - tf) * L < r * 0.8)) continue;
      const lado = i % 2 ? 1 : -1;
      el.push(folha(x, y, b * 0.4, dir + lado * 0.95, 1.7));
      if (soFolhas && i % 3 === 1) el.push(botao(x - lado * b * 0.17 * -s, y - lado * b * 0.17 * c, b * 0.065, 0, 2.4));
    }
    for (const [t, r] of flores) {
      const [x, y] = pt(t);
      if (r === Rm) for (const d of [0.35, -0.35, PI - 0.35, PI + 0.35]) el.push(folha(x + r * 0.5 * Math.cos(dir + d), y + r * 0.5 * Math.sin(dir + d), r * 1.0, dir + d, 1.7));
      el.push(...flor(estilo, x, y, r, dir + 0.3));
    }
  }
  return el;
}

function moldura(p, glifo, final, exemplo) {
  const nx = Math.round(num(p.pontos_largura, 30, 14, 60)), ny = Math.round(num(p.pontos_altura, 30, 14, 60)), ps = num(p.ponto_mm, 2.5, 2, 4);
  const folga = num(p.folga, 0.2, 0.05, 0.5), b = num(p.largura_moldura, 28, 22, 45), dz = 0.2 * (final ? 1 : 2);
  const { furos, margem } = furosGrelha(nx, ny, ps);
  const gx = nx * ps + 2 * margem, gy = ny * ps + 2 * margem, LAB = 1.2;
  const wi = gx - 2 * LAB, hi = gy - 2 * LAB, E = 6, zg = E - 1.4;     // aba da frente: 1,4 mm
  const placa = retR(wi + 2 * b, hi + 2 * b, Math.min(8, b * 0.3)), aberto = [ret(-wi / 2, -hi / 2, wi / 2, hi / 2)];
  const el = String(p.floreado ?? 'Flores') === 'Sem floreados' ? [] : floreados(String(p.floreado ?? 'Flores'), wi, hi, b);
  const livre = off(aberto, 2.6);                                     // o floreado não entra no aro de dentro
  const pegada = dif(uni(el.flatMap((e) => e.forma(1))), livre);
  const cont = semBuracos(uni([...placa, ...off(off(uni([...placa, ...pegada]), 5), -4.4)]));   // a base acompanha as flores que saem do retângulo
  const px = gx / 2 + folga, py = gy / 2 + folga, bolso = [ret(-px, -py, px, py)];
  // linguetas que seguram a grelha por trás
  const ling = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([x, y]) => (x ? ret(x * px - 0.5, -6, x * px + 0.5, 6) : ret(-6, y * py - 0.5, 6, y * py + 0.5)));
  const zl = zg - E_GRELHA - 0.15;
  // furo de fechadura para o prego / parafuso
  const yk = hi / 2 + LAB + folga + 2 + 4.6, kEnt = elipse(0, yk, 4.6, 4.6, 0, 40), kFenda = traco([[0, yk], [0, yk + 8]], 4.2), kLargo = traco([[0, yk], [0, yk + 8]], 9.2);
  const f = [
    { z0: 0, z1: zl - 0.6, regiao: null }, { z0: zl - 0.6, z1: zl, regiao: null, l: 1 }, { z0: zl, z1: zg, regiao: null },
  ].flatMap((q) => { const cortes = [0, 1.6, 4].filter((z) => z > q.z0 && z < q.z1), zs = [q.z0, ...cortes, q.z1]; return zs.slice(1).map((z1, i) => ({ z0: zs[i], z1, l: q.l })); })
    .map(({ z0, z1, l }) => { const zm = (z0 + z1) / 2; return { z0, z1, regiao: dif(cont, [...(l ? dif(bolso, ling) : bolso), ...(zm < 1.6 ? uni([kEnt, ...kFenda]) : zm < 4 ? kLargo : [])]) }; });
  f.push({ z0: zg, z1: E, regiao: dif(cont, aberto) });
  // aros + floreados, em degraus
  const partes = { flores: [], folhas: [], miolos: [] };
  const zMax = Math.max(1.4, ...el.map((e) => e.z0 + e.h));
  for (let z = 0; z < zMax - 1e-6; z += dz) {
    const zm = z + dz / 2, t = (h) => cupula(zm / h);
    const reg = { flores: [], folhas: [], miolos: [] };
    for (const e of el) {
      const u = (zm - e.z0) / e.h;
      if (u < 0 || u >= 0.985) continue;
      let r = e.forma(cupula(u));
      if (e.sulco && u > e.sulco.de) r = dif(r, e.sulco.reg);
      reg[e.cor].push(...r);
    }
    const mi = dif(uni(reg.miolos), livre), fl = dif(dif(uni(reg.flores), livre), mi), fo = dif(dif(uni(reg.folhas), livre), [...mi, ...fl]);
    if (mi.length) partes.miolos.push({ z0: E + z, z1: E + z + dz, regiao: mi });
    if (fl.length) partes.flores.push({ z0: E + z, z1: E + z + dz, regiao: fl });
    if (fo.length) partes.folhas.push({ z0: E + z, z1: E + z + dz, regiao: fo });
    const aros = [];
    if (zm < 1.4) { const k = 1.1 * t(1.4); aros.push(...dif(off(aberto, 1.1 + k), off(aberto, 1.1 - k))); }
    if (zm < 1) { const k = 1 * t(1); aros.push(...dif(off(placa, -1.2 + k), off(placa, -1.2 - k))); }
    if (aros.length) f.push({ z0: E + z, z1: E + z + dz, regiao: dif(uni(aros), [...mi, ...fl, ...fo]) });
  }
  const o1 = { id: 'moldura', partes: [{ id: 'moldura', nome: 'Moldura', cor: hex(p.cor_moldura, '#FFFFFF'), fatias: f }], montado: { p: [0, 0, 0], r: [0, 0, 0] } };
  if (partes.folhas.length) o1.partes.push({ id: 'folhas', nome: 'Folhas e ramos', cor: hex(p.cor_folhas, '#16A34A'), fatias: partes.folhas });
  if (partes.flores.length) o1.partes.push({ id: 'flores', nome: 'Flores', cor: hex(p.cor_flores, '#F472B6'), fatias: partes.flores });
  if (partes.miolos.length) o1.partes.push({ id: 'miolos', nome: soMiolo(p), cor: hex(p.cor_miolos, '#FACC15'), fatias: partes.miolos });
  const o2 = { id: 'grelha', partes: [{ id: 'grelha', nome: 'Grelha para bordar', cor: hex(p.cor_grelha, '#FFFFFF'), fatias: [{ z0: 0, z1: E_GRELHA, regiao: comFuros([ret(-gx / 2, -gy / 2, gx / 2, gy / 2)], furos) }] }], montado: { p: [0, 0, zg - E_GRELHA], r: [0, 0, 0] } };
  if (exemplo) o2.exemplo = { z0: E_GRELHA, z1: E_GRELHA + 0.5, regiao: exemploBordado(nx, ny, ps) };
  const q = bb(cont), L = q.x1 - q.x0, A = q.y1 - q.y0;
  return { objetos: [o1, o2], info: { texto: `${nx} × ${ny} pontos · moldura ${L.toFixed(0)} × ${A.toFixed(0)} mm${Math.max(L, A) > 250 ? ' · ⚠️ maior do que 250 mm: confirma se cabe na tua impressora' : ''}`, largura: L, altura: A } };
}
const soMiolo = (p) => (p.floreado === 'Folhagem' ? 'Bagas' : 'Centro das flores');

// ═══════════════════════════ CONTAS COM LETRAS ═══════════════════════════
// Conta: esfera de raio R cortada por um quadrado (faces planas à frente, atrás e aos lados) e
// por cima/baixo a ±0,7 R (inclinação máxima ≈ 45°, sem suportes). Encaixe hexagonal, para as
// letras ficarem todas viradas para a frente.
const FC = 0.82, FZ = 0.7, ESPIGA = 5, PROF = 1.2;
const hexag = (af, r = 0) => pol(Array.from({ length: 6 }, (_, i) => { const a = PI / 6 + (i * PI) / 3; return [((af / 2 + r) / Math.cos(PI / 6)) * Math.cos(a), ((af / 2 + r) / Math.cos(PI / 6)) * Math.sin(a)]; }));
const CORACAO_C = pol(Array.from({ length: 80 }, (_, i) => { const t = (2 * PI * i) / 80; return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]; }));

/** Cruzamentos da região com a reta y = v → intervalos em x. */
function intervalos(reg, v) {
  const y = v * ESC + 0.37, xs = [];
  for (const p of reg) for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    if ((a.Y > y) !== (b.Y > y)) xs.push(a.X + ((y - a.Y) * (b.X - a.X)) / (b.Y - a.Y));
  }
  xs.sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 50) out.push([xs[i] / ESC, xs[i + 1] / ESC]);
  return out;
}

const CANDEEIRO = { canal: 7 };                                       // furo do cabo (raio)
// Rosca das peças de candeeiro (direita): raio de fora, profundidade (flancos a 45°), passo entre filetes, entradas e altura
const ROSCA = { ext: 12, prof: 1.3, passo: 3, entradas: 2, alt: 9 };
/**
 * Rosca macho por cima, fêmea por baixo; as peças apertam até as faces encostarem e param viradas para a
 * frente. Para isso a fêmea está subida `folga`: o flanco que aperta fica sem folga e ela sobra toda do
 * outro lado. `acerto_frente` (graus) corrige a diferença de cada impressora: + faz a peça rodar mais.
 */
function rosca(p, folga, dz) {
  const { canal } = CANDEEIRO, { ext, prof, passo, entradas, alt } = ROSCA, N = 96, acerto = (num(p.acerto_frente, 0, -45, 45) * PI) / 180;
  const raio = (t, z) => { const f = z / passo - (entradas * t) / (2 * PI); return ext - Math.min(prof, Math.max(0, Math.abs(f - Math.round(f)) * passo - 0.1)); };
  const seccao = (r, sinal = 1) => [pol(Array.from({ length: N }, (_, i) => { const t = (2 * PI * i) / N, q = r(t); return [q * Math.cos(t), sinal * q * Math.sin(t)]; }))];
  const furoCanal = [elipse(0, 0, canal, canal, 0, 40)];
  /** Vazio da fêmea a `z` acima da face de encosto (sinal −1: peça que se imprime virada ao contrário). */
  const vazio = (z, sinal = 1) => seccao((t) => Math.max(raio(t - acerto, z - folga) + folga, ext + folga + 0.4 - z), sinal);
  const femea = (z) => {
    if (z < alt + 0.4) return vazio(z);
    const r = ext + folga - (z - alt - 0.4);                           // teto a 45°
    return r > canal ? [elipse(0, 0, r, r, 0, 64)] : [];
  };
  const macho = (z0) => {
    const f = [], n = Math.round(alt / Math.min(dz, 0.3));
    for (let k = 0; k < n; k++) { const a = (alt * k) / n, b = (alt * (k + 1)) / n, m = (a + b) / 2; f.push({ z0: z0 + a, z1: z0 + b, regiao: dif(seccao((t) => Math.min(raio(t, m), ext - Math.max(0, m - alt + 1.6))), furoCanal) }); }
    return f;
  };
  return { furoCanal, femea, macho, vazio };
}
/** Encaixe hexagonal dos nomes (sem candeeiro): macho por cima, fêmea por baixo. */
function encaixe(af, canal, esp, folga) {
  const furoCanal = canal ? [elipse(0, 0, canal, canal, 0, 40)] : [];
  const femea = (z) => {                                               // encaixe por baixo, com o teto a 45°
    if (z < esp + 0.4) return [hexag(af, folga)];
    const r = af / 2 + folga - (z - esp - 0.4);
    return r > Math.max(canal, 0.4) ? inter([hexag(af, folga)], [elipse(0, 0, r * 1.1, r * 1.1, 0, 40)]) : [];
  };
  const macho = (z0) => { const m = dif([hexag(af)], furoCanal), m2 = dif([hexag(af, -0.6)], furoCanal); return [{ z0, z1: z0 + esp - 0.6, regiao: m }, { z0: z0 + esp - 0.6, z1: z0 + esp, regiao: m2 }]; };
  return { furoCanal, femea, macho };
}

// ── abajur: forma + altura + efeito ──
export const EFEITOS_ABAJUR = ['Plissado', 'Liso', 'Torcido', 'Ondas', 'Facetado', 'Acolchoado', 'Estrelas recortadas', 'Corações recortados', 'Bolinhas recortadas', 'Nome luminoso'];
export const FORMAS_ABAJUR = ['Cónico', 'Direito', 'Redondo', 'Sino'];
const LISO_BASE = 4;                                                   // os primeiros mm são lisos: é onde a aranha se funde à parede
/** Contorno (polar, ρ(φ) com ρ ≤ 1) dos recortes e ângulos dos bicos. */
const RECORTES = {
  'Bolinhas recortadas': { rho: () => 0.92, bicos: [] },
  'Estrelas recortadas': (() => {
    const pts = Array.from({ length: 10 }, (_, i) => { const a = PI / 2 + (PI * i) / 5, r = i % 2 ? 0.46 : 1.08; return [r * Math.cos(a), r * Math.sin(a)]; });
    return { rho: (f) => raioPoligono(pts, f), bicos: pts.map(([x, y]) => Math.atan2(y, x)) };
  })(),
  'Corações recortados': (() => {
    const pts = Array.from({ length: 90 }, (_, i) => { const t = (2 * PI * i) / 90; return [Math.sin(t) ** 3, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2) / 16]; });
    return { rho: (f) => raioPoligono(pts, f), bicos: [PI / 2, -PI / 2] };
  })(),
};
/** Distância do centro à borda de um polígono em estrela, na direção f. */
function raioPoligono(pts, f) {
  const c = Math.cos(f), s = Math.sin(f);
  let m = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length], dx = bx - ax, dy = by - ay, det = dx * s - dy * c;
    if (Math.abs(det) < 1e-12) continue;
    const t = (ay * dx - ax * dy) / det, u = (ay * c - ax * s) / det;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) m = Math.max(m, t);
  }
  return m;
}
/** Malha fechada do abajur (abertura maior na mesa) → { partes: [{ id, tri }], ri: alcance da aranha, hA, efeito }. */
function malhaAbajur(p, s, glifo, final) {
  const hA = num(p.altura_abajur, Math.max(150, s * 2.6), 110, 200), rb = Math.max(62, s * 1.25);
  const forma = FORMAS_ABAJUR.includes(p.forma_abajur) ? p.forma_abajur : 'Cónico';
  let efeito = EFEITOS_ABAJUR.includes(p.efeito_abajur) ? p.efeito_abajur : 'Plissado';
  const nome = efeito === 'Nome luminoso' ? String(p.nome_abajur ?? '').trim() : '';
  if (efeito === 'Nome luminoso' && (!nome || !glifo)) efeito = 'Liso';
  const forca = { Suave: 0.6, Forte: 1.25 }[p.relevo_abajur] ?? 1, fino = { Largo: 0, Fino: 2 }[p.detalhe_abajur] ?? 1;
  const perfil = (z) => {
    const t = Math.max(0, Math.min(1, (z - LISO_BASE) / (hA - LISO_BASE)));
    if (forma === 'Direito') return rb;
    if (forma === 'Redondo') return rb * (0.82 + 0.2 * Math.sin(PI * (0.06 + 0.88 * t)));
    if (forma === 'Sino') return rb * (0.6 + 0.4 * (1 - t) ** 2.2);
    return rb * (1 - 0.32 * t);
  };
  const sobe = (z) => { const t = Math.max(0, Math.min(1, (z - LISO_BASE) / 10)); return t * t * (3 - 2 * t); };
  const r0 = perfil(0), tri = [], luz = [];
  const pt = (t, r, z) => [r * Math.cos(t), r * Math.sin(t), z];
  const q = (dst, A, B, D, F) => { dst.push(...A, ...B, ...D, ...A, ...D, ...F); };
  const passos = (a, b, d) => { const n = Math.max(1, Math.ceil((b - a) / d)); return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / n); };
  /** Grelha N colunas × zs entre re(i, z) e rd(i, z). `marca(i, k)`: célula que vai para a parte luminosa. */
  const grelha = (N, zs, re, rd, { fundo = true, topo = true, marca = null } = {}) => {
    const ang = Array.from({ length: N }, (_, i) => (2 * PI * i) / N - PI / 2);
    const E = zs.map((z) => ang.map((t, i) => pt(t, re(i, z, t), z))), D = zs.map((z) => ang.map((t, i) => pt(t, rd(i, z, t), z))), u = zs.length - 1;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      for (let k = 0; k < u; k++) { q(marca?.(i, k) ? luz : tri, E[k][i], E[k][j], E[k + 1][j], E[k + 1][i]); q(tri, D[k][j], D[k][i], D[k + 1][i], D[k + 1][j]); }
      if (fundo) q(tri, D[0][i], D[0][j], E[0][j], E[0][i]);
      if (topo) q(tri, D[u][j], D[u][i], E[u][i], E[u][j]);
    }
  };
  let ri = r0 - 0.7;

  if (efeito === 'Facetado') {
    // anéis alternados de triângulos planos; o meio de uma face fica por cima de cada braço da aranha
    const n = [8, 12, 20][fino], nz = Math.max(3, Math.round(hA / ((2 * PI * r0) / n))), esp = 1.3 / Math.cos(PI / n);
    const anel = (k, e) => Array.from({ length: n }, (_, i) => pt((2 * PI * (i + (k % 2 ? 0 : 0.5))) / n, perfil((hA * k) / nz) - e, (hA * k) / nz));
    const E = [], D = [];
    for (let k = 0; k <= nz; k++) { E.push(anel(k, 0)); D.push(anel(k, esp)); }
    const t3 = (A, B, F) => tri.push(...A, ...B, ...F);
    for (let k = 0; k < nz; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, h = (i + n - 1) % n;
      for (const [G, inv] of [[E, false], [D, true]]) {
        const f = inv ? (a, b, c) => t3(b, a, c) : t3;
        if (k % 2 === 0) { f(G[k][i], G[k][j], G[k + 1][j]); f(G[k][i], G[k + 1][j], G[k + 1][i]); } else { f(G[k][i], G[k][j], G[k + 1][i]); f(G[k][i], G[k + 1][i], G[k + 1][h]); }
      }
    }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; q(tri, D[0][i], D[0][j], E[0][j], E[0][i]); q(tri, D[nz][j], D[nz][i], E[nz][i], E[nz][j]); }
    ri = r0 * Math.cos(PI / n) - 0.7;
  } else if (RECORTES[efeito]) {
    // ladrilhos com um recorte no meio, em filas desencontradas
    const { rho, bicos } = RECORTES[efeito], M = final ? 12 : 8, ES = 1.6, z0 = 9, z1 = hA - 7;
    const nT = [14, 20, 28][fino], nR = Math.max(2, Math.round((z1 - z0) / ((2 * PI * (r0 + perfil(hA)) / 2) / nT))), N = nT * M;
    const ang = (i) => (2 * PI * (((i % N) + N) % N)) / N - PI / 2, zf = (k) => z0 + ((z1 - z0) * k) / (nR * M);
    const aro = (a, b) => [...passos(a, b, 2.5), b], re = (i, z) => perfil(z), rd = (i, z) => perfil(z) - ES;
    grelha(N, aro(0, z0), re, rd, { topo: false });
    grelha(N, aro(z1, hA), re, rd, { fundo: false });
    const lado = [];
    for (let k = 0; k < M; k++) lado.push([k, 0]); for (let k = 0; k < M; k++) lado.push([M, k]);
    for (let k = 0; k < M; k++) lado.push([M - k, M]); for (let k = 0; k < M; k++) lado.push([0, M - k]);
    const tam = 0.62 + 0.14 * (forca - 1) / 0.4, nP = lado.length;
    for (let r = 0; r < nR; r++) {
      const zc = (zf(r * M) + zf((r + 1) * M)) / 2, Rc = perfil(zc), hx = (PI * Rc) / nT, hy = (zf((r + 1) * M) - zf(r * M)) / 2, R0 = Math.min(hx, hy) * tam;
      const fs = lado.map(([a, b]) => Math.atan2((b / M - 0.5) * hy, (a / M - 0.5) * hx));
      for (const b of bicos) { let m = 0, d = 9; fs.forEach((f, i) => { const e = Math.abs(Math.atan2(Math.sin(f - b), Math.cos(f - b))); if (e < d) { d = e; m = i; } }); fs[m] = b; }
      const furo = fs.map((f) => { const d = rho(f) * R0; return [d * Math.cos(f), d * Math.sin(f)]; });
      for (let c = 0; c < nT; c++) {
        const i0 = c * M + (r % 2) * (M / 2), tc = ((2 * PI) / N) * (i0 + M / 2) - PI / 2;
        const borda = (e) => lado.map(([a, b]) => { const z = zf(r * M + b); return pt(ang(i0 + a), perfil(z) - e, z); });
        const dentro = (e) => furo.map(([x, y]) => pt(tc + x / Rc, perfil(zc + y) - e, zc + y));
        const bE = borda(0), bD = borda(ES), fE = dentro(0), fD = dentro(ES);
        for (let a = 0; a < nP; a++) { const b = (a + 1) % nP; q(tri, bE[a], bE[b], fE[b], fE[a]); q(tri, bD[b], bD[a], fD[a], fD[b]); q(tri, fE[a], fE[b], fD[b], fD[a]); }
      }
    }
  } else if (efeito === 'Nome luminoso') {
    // letras mais finas do que a parede (a luz passa mais): à frente e atrás, a meia altura
    const ES = 2.2, FINO = 0.8, zc = hA * 0.5, Rc = perfil(zc), cel = final ? 0.45 : 0.9;
    const reg = textoEm(nome, num(p.tamanho_nome_abajur, 34, 14, 60), 0.24 * 2 * PI * Rc, hA * 0.55, glifo, final), b = bb(reg);
    const N = 4 * Math.ceil((2 * PI * r0) / cel / 4), dx = (2 * PI * Rc) / N, y0 = zc + b.y0 - 1, y1 = zc + b.y1 + 1;
    const zs = [...[0, LISO_BASE], ...passos(LISO_BASE, y0, 4).slice(1), ...passos(y0, y1, cel), ...passos(y1, hA, 4), hA];
    // fração de cada coluna dentro da letra, por linha (suaviza o contorno)
    const cob = zs.map((z) => {
      const l = new Float32Array(N);
      if (z < y0 - 1e-6 || z > y1 + 1e-6) return l;
      for (const d of [-0.33, 0, 0.33]) for (const [a, c] of intervalos(reg, z - zc + d * cel)) for (const volta of [0, N / 2]) {
        for (let i = Math.floor(a / dx) - 1; i <= Math.ceil(c / dx) + 1; i++) { const f = Math.min(c, (i + 0.5) * dx) - Math.max(a, (i - 0.5) * dx); if (f > 0) l[(((i + volta) % N) + N) % N] += f / dx / 3; }
      }
      return l;
    });
    const linha = new Map(zs.map((z, k) => [z, cob[k]]));
    grelha(N, zs, (i, z) => perfil(z) - (ES - FINO) * Math.min(1, linha.get(z)[i]), (i, z) => perfil(z) - ES, { marca: (i, k) => { const j = (i + 1) % N; return cob[k][i] + cob[k][j] + cob[k + 1][i] + cob[k + 1][j] > 2; } });
  } else {
    const dzA = final ? 1.5 : 3, ES = 1.2;
    let N = 192, zs = [...passos(0, LISO_BASE, 2), ...passos(LISO_BASE, hA, dzA), hA], onda = null, grossa = false;
    if (efeito === 'Plissado') { const n = [32, 48, 64][fino], a = 2.2 * forca; N = n * 8; onda = (t) => [a * Math.cos(n * t), -a * n * Math.sin(n * t)]; }
    if (efeito === 'Torcido') { const n = [8, 12, 18][fino], a = [4.4, 3.8, 2.7][fino] * forca, k = ([0.9, 0.75, 0.6][fino]) / hA; N = n * (final ? 32 : 20); onda = (t, z) => { const u = n * (t - k * z); return [a * Math.cos(u), -a * n * Math.sin(u)]; }; }
    if (efeito === 'Ondas') { const v = Math.round(hA / [32, 22, 14][fino]), l = hA / v, a = 0.072 * l * forca; zs = [...passos(0, LISO_BASE, 2), ...passos(LISO_BASE, hA, l / (final ? 20 : 12)), hA]; onda = (t, z) => [a * Math.sin((2 * PI * z) / l), 0]; }
    if (efeito === 'Acolchoado') {
      const n = [10, 14, 20][fino], v = Math.max(3, Math.round(hA / ((2 * PI * r0) / n))), a = [4, 3, 1.7][fino] * forca;
      N = n * (final ? 32 : 16); zs = [...passos(0, LISO_BASE, 2), ...passos(LISO_BASE, hA, hA / v / (final ? 32 : 16)), hA]; grossa = true;
      onda = (t, z) => { const A = (n * t) / 2, B = (PI * v * z) / hA; return [a * Math.sqrt(Math.abs(Math.sin(A + B) * Math.sin(A - B))), 0]; };
    }
    const re = (i, z, t) => perfil(z) + (onda ? onda(t, z)[0] * sobe(z) : 0);
    // a parede mantém a espessura também nas encostas das pregas
    const rd = (i, z, t) => { if (grossa || !onda) return perfil(z) - ES; const d = (onda(t, z)[1] * sobe(z)) / perfil(z); return re(i, z, t) - ES * Math.sqrt(1 + d * d); };
    grelha(N, zs, re, rd);
  }
  return { tri: Float32Array.from(tri), luz: Float32Array.from(luz), ri, hA, efeito, forma, nome };
}

/** Base (com saída do cabo), topo (casquilho E14, tubo M10) e abajur para uma coluna com `altura` mm. */
function suporteCandeeiro(p, { s, R, altura, folga, dz, glifo, final }) {
  const { canal } = CANDEEIRO, { macho, vazio } = rosca(p, folga, dz), objetos = [];
  const Rb = Math.min(105, Math.max(s * 1.05, altura * 0.27)), hb = 26, corB = hex(p.cor_base, '#1E3A8A');
  const fB = [], RC = 18, z45 = 10, zs = [0, 3, 9]; for (let z = 10; z < 21.2; z += dz) zs.push(z); zs.push(21.2, 22); for (let z = 22; z < hb - 1e-6; z += dz) zs.push(z); zs.push(hb);
  const zz = [...new Set(zs.map((z) => Math.round(z * 1000) / 1000))].sort((x, y) => x - y);
  for (let k = 0; k + 1 < zz.length; k++) {
    const z0 = zz[k], z1 = zz[k + 1], zm = (z0 + z1) / 2, u = Math.max(0, (zm - 21) / 5);
    const ext = elipse(0, 0, Rb - 5 * (1 - cupula(u)), undefined, 0, 160);
    const rc = zm < z45 ? RC : Math.max(canal, RC - (zm - z45));     // câmara do cabo, teto a 45°
    const cortes = [elipse(0, 0, rc, rc, 0, 64)];
    if (zm < 9) cortes.push(...(zm < 3 ? [ret(-4.5, 0, 4.5, RC + 5), ret(-4.5, RC + 9, 4.5, Rb + 5)] : [ret(-4.5, 0, 4.5, Rb + 5)]));   // saída do cabo, com barra para a braçadeira
    fB.push({ z0, z1, regiao: dif([ext], uni(cortes)) });
  }
  fB.push(...macho(hb));
  objetos.push({ id: 'base', partes: [{ id: 'base', nome: 'Base', cor: corB, fatias: fB }], montado: { p: [0, 0, 0], r: [0, 0, 0] } });
  const zBase = hb;
  // topo (imprime-se virado: a placa do casquilho na mesa)
  const rT = Math.sqrt(R * R - (FZ * R) ** 2), hT = 4 + 6 + ROSCA.alt + 0.4, fT = [], zt = [0]; for (let z = dz; z < hT - 1e-6; z += dz) zt.push(z); zt.push(hT);
  const zq = [...new Set([...zt, 4, 10].map((z) => Math.round(z * 1000) / 1000))].sort((x, y) => x - y);
  for (let k = 0; k + 1 < zq.length; k++) {
    const z0 = zq[k], z1 = zq[k + 1], zm = (z0 + z1) / 2, re = Math.max(15, rT - 4) + (Math.max(rT, 16) - Math.max(15, rT - 4)) * Math.min(1, zm / 5);
    const dentro = zm < 4 ? [elipse(0, 0, 5.25, 5.25, 0, 40)] : zm < 10 ? [elipse(0, 0, 10.5, 10.5, 0, 48)] : vazio(hT - zm, -1);
    fT.push({ z0, z1, regiao: dif([elipse(0, 0, re, re, 0, 96)], uni(dentro)) });
  }
  const zTopo = zBase + altura;
  objetos.push({ id: 'topo', partes: [{ id: 'base', nome: 'Topo (casquilho)', cor: corB, fatias: fT }], montado: { p: [0, 0, zTopo + hT], r: [PI, 0, 0] } });
  let alt = zTopo + hT, abajur = null;
  if (!/^sem/i.test(String(p.abajur ?? ''))) {
    const { tri, luz, ri, hA, ...ab } = malhaAbajur(p, s, glifo, final), cor = hex(p.cor_abajur, '#FFFFFF');
    const aranha = dif(uni([elipse(0, 0, 15, 15, 0, 64), ret(-ri, -5, ri, 5), ret(-5, -ri, 5, ri)]), [elipse(0, 0, 5.25, 5.25, 0, 40)]);
    const partes = [{ id: 'abajur', nome: 'Abajur', cor, tri, fatias: [{ z0: 0, z1: 3, regiao: aranha }] }];
    if (luz.length) partes.push({ id: 'abajur_luz', nome: 'Abajur', cor, tri: luz });   // mesma peça: só a pré-visualização a distingue
    objetos.push({ id: 'abajur', partes, montado: { p: [0, 0, alt], r: [0, 0, 0] } });
    abajur = ab;
    alt += hA;
  }
  return { objetos, zBase, alt, Rb, abajur };
}

function contas(p, glifo, final) {
  const uso = String(p.usar ?? 'Candeeiro (casquilho E14)'), cand = uso.startsWith('Candeeiro'), horiz = uso.includes('horizontal');
  const s = num(p.tamanho, 50, cand ? 46 : 26, 80), R = s / 2 / FC, a = s / 2, H = 2 * FZ * R, dz = final ? 0.2 : 0.5;
  const folga = num(p.folga, 0.25, 0.1, 0.5), sa = semAmsBC(p);
  const canal = cand ? CANDEEIRO.canal : 0;
  const letras = [...String(p.nome ?? 'MIA').toLocaleUpperCase('pt-PT')].filter((c) => c.trim()).slice(0, cand ? 8 : 12);
  if (!letras.length) letras.push('*');
  // letras: todas à mesma escala, dentro do círculo da face plana
  const rFace = Math.sqrt(R * R - a * a) * 0.92;
  const crus = letras.map((c) => {
    const r = c === '*' ? [CORACAO_C.map((q) => ({ X: q.X, Y: q.Y }))] : glifo ? textoParaPaths(c, 30, glifo, final) : [];
    if (!r.length) return null;
    const q = bb(r); return { r, cx: (q.x0 + q.x1) / 2, cy: (q.y0 + q.y1) / 2, d: Math.hypot(q.x1 - q.x0, q.y1 - q.y0) / 2, h: q.y1 - q.y0 };
  });
  const kL = Math.min(...crus.filter(Boolean).map((c) => Math.min(rFace / c.d, (1.45 * rFace) / c.h)), 1e3);
  const regs = crus.map((c) => (c ? c.r.map((pt) => pt.map((q) => ({ X: Math.round((q.X - c.cx * ESC) * kL), Y: Math.round((q.Y - c.cy * ESC) * kL) }))) : []));
  const cCorpo = hex(p.cor_contas, '#FFFFFF'), cLetra = hex(p.cor_letras, '#111111');

  const secao = (z) => { const r = Math.sqrt(Math.max(0, R * R - z * z)); return r <= a ? [elipse(0, 0, r, r, 0, 56)] : inter([elipse(0, 0, r, r, 0, 72)], [ret(-a, -a, a, a)]); };
  const { furoCanal, femea, macho } = cand ? rosca(p, folga, dz) : encaixe(Math.max(8, s * 0.34), 0, Math.min(ESPIGA, s * 0.12), folga);

  const nL = letras.length, objs = [];
  letras.forEach((c, i) => {
    const primeira = i === 0, ultima = i === nL - 1;
    const temMacho = cand || (horiz ? !ultima : !primeira), temFemea = cand || horiz ? cand || !primeira : true;
    // letra no plano (x da conta, z da conta); na horizontal roda 90° para se ler deitada
    const reg = horiz ? regs[i].map((pt) => pt.map((q) => ({ X: -q.Y, Y: q.X }))) : regs[i];
    const cova = sa ? off(reg, 0.15) : reg;
    const corpo = [], letra = [];
    const zs = []; for (let z = 0; z < H - 1e-6; z += dz) zs.push(z); zs.push(H);
    for (let k = 0; k + 1 < zs.length; k++) {
      const z0 = zs[k], z1 = zs[k + 1], zm = (z0 + z1) / 2, sec = secao(zm - H / 2);
      const iv = intervalos(cova, zm - H / 2);
      const bloco = iv.map(([x0, x1]) => ret(x0, -a - 1, x1, -a + PROF));
      const cortes = [...furoCanal, ...(temFemea ? femea(zm) : []), ...bloco];
      corpo.push({ z0, z1, regiao: cortes.length ? dif(sec, uni(cortes)) : sec });
      if (!sa && iv.length) letra.push({ z0, z1, regiao: inter(sec, bloco) });
    }
    if (temMacho) corpo.push(...macho(H));
    const partes = [{ id: 'contas', nome: 'Contas', cor: cCorpo, fatias: corpo }];
    if (letra.length) partes.push({ id: 'letras', nome: 'Letras', cor: cLetra, fatias: letra });
    objs.push({ id: `conta_${i}`, letra: c, partes, reg: regs[i] });
  });

  const extra = [];
  let zBase = 0, alt = 0, info;
  if (cand) {
    const sp = suporteCandeeiro(p, { s, R, altura: nL * H, folga, dz, glifo, final });
    extra.push(...sp.objetos); zBase = sp.zBase; alt = sp.alt;
    const { Rb } = sp;
    info = { texto: `${nL} ${nL === 1 ? 'conta' : 'contas'} · base Ø ${(2 * Rb).toFixed(0)} mm · altura ≈ ${alt.toFixed(0)} mm`, altura: alt };
  } else if (!horiz) {
    const Rb = Math.max(s * 0.62, nL * H * 0.2), hb = Math.max(5, s * 0.12), fB = [];
    for (let z = 0; z < hb - 1e-6; z += dz) { const z1 = Math.min(hb, z + dz), u = Math.max(0, ((z + z1) / 2 - hb + 3) / 3); fB.push({ z0: z, z1, regiao: [elipse(0, 0, Rb - 3 * (1 - cupula(u)), undefined, 0, 120)] }); }
    fB.push(...macho(hb));
    extra.push({ id: 'base', partes: [{ id: 'base', nome: 'Base', cor: hex(p.cor_base, '#1E3A8A'), fatias: fB }], montado: { p: [0, 0, 0], r: [0, 0, 0] } });
    zBase = hb; alt = hb + nL * H;
    info = { texto: `${nL} ${nL === 1 ? 'conta' : 'contas'} · altura ${alt.toFixed(0)} mm`, altura: alt };
  } else info = { texto: `${nL} ${nL === 1 ? 'conta' : 'contas'} · comprimento ${(nL * H).toFixed(0)} mm`, altura: s, largura: nL * H };

  objs.forEach((o, i) => { o.montado = horiz ? { p: [(i - nL / 2) * H, 0, a], r: [0, PI / 2, 0] } : { p: [0, 0, zBase + (nL - 1 - i) * H], r: [0, 0, 0] }; });
  if (sa) {                                                            // letras à parte, deitadas, para colar
    const e = PROF + 0.4;
    objs.slice().forEach((o, i) => {
      if (!o.reg.length) return;
      const base = o.montado.p, m = horiz ? [base[0] + H / 2, -a + PROF, a] : [0, -a + PROF, base[2] + H / 2];
      extra.push({ id: `letra_${i}`, partes: [{ id: 'letras', nome: 'Letras', cor: cLetra, fatias: [{ z0: 0, z1: e, regiao: o.reg }] }], montado: { p: m, r: [PI / 2, 0, 0] } });
    });
  }
  return { objetos: [...objs, ...extra], info };
}

// ═══════════════════════════ CANDEEIRO MODULAR ═══════════════════════════
// Coluna de 3 a 6 peças trocáveis, com o encaixe, a base, o topo e o abajur das contas com letras.
// Todas as peças têm raio máximo R (o da conta do mesmo tamanho) e nenhuma parede passa dos ≈ 45°.
export const PECAS_CANDEEIRO = ['Esfera', 'Cubo', 'Disco', 'Gomos', 'Torcido', 'Bola de futebol', 'Bola de basquetebol', 'Bola de ténis', 'Conta com letra'];
export const MAX_PECAS = 6;
const PECAS_OMISSAO = ['Cubo', 'Bola de futebol', 'Bola de basquetebol', 'Bola de ténis', 'Gomos', 'Esfera'];
const CORES_OMISSAO = ['#1E3A8A', '#FFFFFF', '#F97316', '#FACC15', '#16A34A', '#FFFFFF'];
const CORES_BOLA = { 'Bola de futebol': ['#FFFFFF', '#111111'], 'Bola de basquetebol': ['#F97316', '#111111'], 'Bola de ténis': ['#FACC15', '#FFFFFF'] };
const PROF_COR = 1.2;                                                  // espessura da segunda cor nas bolas

// desenhos das bolas: (x, y, z) na esfera de raio 1 → true onde é a segunda cor; frente = −y; m = meia-linha
const esc3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const FUTEBOL = (() => {
  const f = (1 + Math.sqrt(5)) / 2, v = [], k = Math.hypot(1, f);
  for (const a of [-1, 1]) for (const b of [-f, f]) v.push([0, a, b], [a, b, 0], [b, 0, a]);
  // roda à volta de x até um vértice (0, −1, −φ) ficar virado para a frente
  const t = Math.atan2(f, 1), c = Math.cos(t), s = Math.sin(t);
  const pent = v.map(([x, y, z]) => [x / k, (y * c + z * s) / k, (-y * s + z * c) / k]), hexs = [];
  const perto = (a, b) => esc3(a, b) > 0.4 && esc3(a, b) < 0.5;
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let l = j + 1; l < 12; l++) if (perto(pent[i], pent[j]) && perto(pent[j], pent[l]) && perto(pent[i], pent[l])) {
    const n = [0, 1, 2].map((q) => pent[i][q] + pent[j][q] + pent[l][q]), d = Math.hypot(...n);
    hexs.push(n.map((q) => q / d));
  }
  return { pent, hexs };
})();
const COSTURA = Array.from({ length: 300 }, (_, i) => { const t = (2 * PI * i) / 300; return [0.72 * Math.cos(t) + 0.28 * Math.cos(3 * t), -2 * Math.sqrt(0.72 * 0.28) * Math.sin(2 * t), 0.72 * Math.sin(t) - 0.28 * Math.sin(3 * t)]; });
const DESENHOS = {
  'Bola de futebol': (q, m) => {
    let p = -2, a = -2, b = -2;
    for (const n of FUTEBOL.pent) p = Math.max(p, esc3(q, n) / 2.32744);
    for (const n of FUTEBOL.hexs) { const d = esc3(q, n) / 2.26728; if (d > a) { b = a; a = d; } else if (d > b) b = d; }
    return p > a || (a - b) * 2.26728 < m * 1.4;
  },
  'Bola de basquetebol': (q, m) => Math.abs(q[2]) < m || Math.abs(q[0]) < m || Math.abs(Math.acos(Math.min(1, Math.abs(q[0]))) - 0.82) < m,
  'Bola de ténis': (q, m) => { const lim = Math.cos(m * 1.5); for (const c of COSTURA) if (esc3(q, c) > lim) return true; return false; },
};
/** Região da segunda cor na fatia de raio r à altura z (coroa com `prof` de espessura). */
function pintura(desenho, r, z, R, m, prof, n) {
  const em = (t) => desenho([(r / R) * Math.cos(t), (r / R) * Math.sin(t), z / R], m), v = [];
  for (let i = 0; i < n; i++) v.push(em((2 * PI * i) / n));
  const fora = r + 1, dentro = r - prof;
  if (v.every(Boolean)) return dif([elipse(0, 0, fora, fora, 0, 96)], [elipse(0, 0, dentro, dentro, 0, 96)]);
  const muda = (i) => { let a = (2 * PI * i) / n, b = (2 * PI * (i + 1)) / n; const va = em(a); for (let k = 0; k < 6; k++) { const c = (a + b) / 2; if (em(c) === va) a = c; else b = c; } return (a + b) / 2; };
  const out = [];
  for (let i = 0; i < n; i++) {
    if (v[i] || !v[(i + 1) % n]) continue;
    let j = i + 1; while (v[(j + 1) % n]) j++;
    const t0 = muda(i), t1 = muda(j), k = Math.max(1, Math.ceil((t1 - t0) / 0.09)), pts = [];
    if ((t1 - t0) * r < 0.35) continue;
    for (let q = 0; q <= k; q++) { const t = t0 + ((t1 - t0) * q) / k; pts.push([fora * Math.cos(t), fora * Math.sin(t)]); }
    for (let q = k; q >= 0; q--) { const t = t0 + ((t1 - t0) * q) / k; pts.push([dentro * Math.cos(t), dentro * Math.sin(t)]); }
    out.push(pol(pts));
  }
  return uni(out);
}
/** Forma de cada peça: altura e secção (região) à altura z. */
function formaPeca(tipo, R) {
  const H = 2 * FZ * R, esf = (z) => Math.sqrt(Math.max(0, R * R - (z - H / 2) ** 2));
  const onda = (n, raio) => [pol(Array.from({ length: n }, (_, i) => { const t = (2 * PI * i) / n, r = raio(t); return [r * Math.cos(t), r * Math.sin(t)]; }))];
  if (tipo === 'Cubo') {
    const l = 1.5 * R, c = 3;                                          // arestas chanfradas a 45°
    return { H: l, sec: (z) => { const d = Math.max(0, c - Math.min(z, l - z)); return retR(l - 2 * d, l - 2 * d, 5 - d); } };
  }
  if (tipo === 'Disco') {
    const h = Math.max(16, 0.58 * R), c = h * 0.32, ro = c * Math.SQRT2;   // bordo em arco até 45°
    return { H: h, sec: (z) => { const d = Math.max(0, c - Math.min(z, h - z)), r = R - ro + Math.sqrt(ro * ro - d * d); return [elipse(0, 0, r, r, 0, 96)]; } };
  }
  if (tipo === 'Gomos') return { H, sec: (z) => { const r = esf(z); return onda(160, (t) => r * (0.94 + 0.06 * (2 * Math.abs(Math.cos(5 * t)) - 1))); } };
  if (tipo === 'Torcido') return { H, sec: (z) => { const d = Math.max(0, 2.5 - Math.min(z, H - z)), a = (z / H) * (PI / 3); return onda(144, (t) => R * (0.86 + 0.09 * Math.cos(6 * (t - a))) - d); } };
  return { H, sec: (z) => { const r = esf(z); return [elipse(0, 0, r, r, 0, 96)]; }, raio: esf };
}

function candeeiro(p, glifo, final) {
  const s = num(p.tamanho, 50, 46, 60), R = s / 2 / FC, folga = num(p.folga, 0.25, 0.1, 0.5), dz = final ? 0.2 : 0.6, sa = semAmsBC(p);
  const { furoCanal, femea, macho } = rosca(p, folga, dz);
  const n = Math.round(num(p.num_pecas, 4, 3, MAX_PECAS)), classicas = !/escolha/i.test(String(p.cores_bolas ?? ''));
  const tipos = Array.from({ length: n }, (_, i) => (PECAS_CANDEEIRO.includes(p[`peca_${i + 1}`]) ? p[`peca_${i + 1}`] : PECAS_OMISSAO[i]));
  const cDet = hex(p.cor_detalhes, '#111111');
  // contas com letras: feitas pelo gerador das contas; leem-se de cima para baixo
  const comLetra = tipos.map((t, i) => (t === 'Conta com letra' ? i : -1)).filter((i) => i >= 0).reverse();
  let feitas = [];
  if (comLetra.length) {
    const txt = [...String(p.letras ?? '')].filter((c) => c.trim()).slice(0, comLetra.length).join('').padEnd(comLetra.length, '*');
    feitas = contas({ ...p, usar: 'Candeeiro', nome: txt, tamanho: s, abajur: 'Sem abajur' }, glifo, final).objetos;
  }
  const objetos = [], letras = [], nomes = [];
  let z = 0;
  tipos.forEach((tipo, i) => {
    const chave = `cor_${i + 1}`, cor = hex(p[chave], CORES_OMISSAO[i]), id = `peca_${i + 1}`;
    const poe = (partes, H) => { objetos.push({ id, tipo, partes, zRel: z }); z += H; };
    if (tipo === 'Conta com letra') {
      const k = comLetra.indexOf(i), o = feitas.find((q) => q.id === `conta_${k}`), l = feitas.find((q) => q.id === `letra_${k}`), H = 2 * FZ * R;
      nomes.push(`Conta com letra (${o.letra === '*' ? 'coração' : o.letra})`);
      if (l) letras.push({ id: `letra_${i + 1}`, partes: l.partes.map((q) => ({ ...q, chave: 'cor_detalhes', cor: cDet })), zRel: z + H / 2, y: l.montado.p[1] });
      poe(o.partes.map((q) => (q.id === 'letras' ? { ...q, nome: 'Letras e desenhos', chave: 'cor_detalhes', cor: cDet } : { ...q, nome: 'Peças', chave, cor })), H);
      return;
    }
    nomes.push(tipo);
    const { H, sec, raio } = formaPeca(tipo, R), desenho = DESENHOS[tipo], corpo = [], tinta = [];
    const m = 0.95 / R, prof = sa ? 0.6 : PROF_COR;                    // linhas de ≈ 1,9 mm
    const zs = []; for (let q = 0; q < H - dz * 0.4; q += dz) zs.push(q); zs.push(H);
    for (let k = 0; k + 1 < zs.length; k++) {
      const z0 = zs[k], z1 = zs[k + 1], zm = (z0 + z1) / 2, reg = dif(sec(zm), uni([...furoCanal, ...femea(zm)]));
      const pt = desenho ? pintura(desenho, raio(zm), zm - H / 2, R, m, prof, final ? 360 : 180) : [];
      corpo.push({ z0, z1, regiao: pt.length ? dif(reg, pt) : reg });
      if (!sa && pt.length) tinta.push({ z0, z1, regiao: inter(reg, pt) });
    }
    corpo.push(...macho(H));
    const classica = classicas && CORES_BOLA[tipo];
    const partes = [{ id: 'peca', nome: 'Peças', chave: classica ? null : chave, cor: classica ? classica[0] : cor, fatias: corpo }];
    if (tinta.length) partes.push({ id: 'desenho', nome: 'Letras e desenhos', chave: classica ? null : 'cor_detalhes', cor: classica ? classica[1] : cDet, fatias: tinta });
    poe(partes, H);
  });
  const sp = suporteCandeeiro(p, { s, R, altura: z, folga, dz, glifo, final });
  for (const o of objetos) o.montado = { p: [0, 0, sp.zBase + o.zRel], r: [0, 0, 0] };
  for (const o of letras) o.montado = { p: [0, o.y, sp.zBase + o.zRel], r: [PI / 2, 0, 0] };
  return { objetos: [...objetos, ...letras, ...sp.objetos], info: { texto: `${n} peças · base Ø ${(2 * sp.Rb).toFixed(0)} mm · altura ≈ ${sp.alt.toFixed(0)} mm`, altura: sp.alt, pecas: nomes, abajur: sp.abajur } };
}

// ═══════════════════════════ ENTRADA ═══════════════════════════
export function gerarBordadoContas(gerador, params, glifo, { final = true, exemplo = false } = {}) {
  const p = params ?? {};
  let r;
  if (gerador === GERADOR_CONTAS) r = contas(p, glifo, final);
  else if (gerador === GERADOR_CANDEEIRO) r = candeeiro(p, glifo, final);
  else r = p.produto === 'etiqueta' ? etiqueta(p, glifo, final, exemplo) : p.produto === 'moldura' ? moldura(p, glifo, final, exemplo) : portaChaves(p, glifo, final, exemplo);
  arrumar(r.objetos);
  return { ...r, semAms: semAmsBC(p) };
}

const mesmaRegiao = (a, b) => a === b || (a.length === b.length && a.every((p, i) => p.length === b[i].length && p.every((q, k) => q.X === b[i][k].X && q.Y === b[i][k].Y)));
/** Triângulos de uma parte (sem posição). */
export function trisParte(parte) {
  const t = [];
  pedacosParte(parte, (b) => { for (let i = 0; i < b.length; i++) t.push(b[i]); });
  return t;
}
/** Triângulos de uma parte aos pedaços: `usa(bloco)` por cada fatia, para não os ter todos em memória. */
export function pedacosParte(parte, usa) {
  const juntas = [];                                                   // fatias seguidas iguais → uma só (menos triângulos)
  for (const f of parte.fatias ?? []) {
    if (!f.regiao.length) continue;
    const u = juntas[juntas.length - 1];
    if (u && Math.abs(u.z1 - f.z0) < 1e-9 && mesmaRegiao(u.regiao, f.regiao)) u.z1 = f.z1; else juntas.push({ ...f });
  }
  for (const f of juntas) usa(fatiasParaTriangulos([f]));
  if (parte.tri) usa(parte.tri);
}

/** Para o prato: uma entrada por cor/peça [{ nome, cor, tri }]; filtro opcional por objeto. */
export function partesNaMesa(r, filtro = null) {
  const m = new Map();
  for (const o of r.objetos) {
    if (filtro && !filtro(o)) continue;
    for (const pt of o.partes) {
      const k = `${pt.nome}|${pt.cor}`;
      if (!m.has(k)) m.set(k, { nome: pt.nome, cor: pt.cor, tri: [] });
      const alvo = m.get(k).tri, t = trisParte(pt);
      for (let i = 0; i < t.length; i += 3) alvo.push(t[i] + o.mesa[0], t[i + 1] + o.mesa[1], t[i + 2]);
    }
  }
  return [...m.values()].filter((x) => x.tri.length);
}

const guiaRosca = (nome) => [`Montagem: as ${nome} enroscam umas nas outras (rosca direita, volta e meia) até as faces encostarem, e param viradas para a frente.`,
  '  Imprime primeiro duas para experimentar. Se ficarem presas, aumenta a «Folga das roscas»; se pararem tortas, usa o «Acerto da frente».'];
/** Avisos e ordem de montagem do candeeiro (230 V). */
const guiaEletrica = (pecas, ultima) => ['',
    'CANDEEIRO — 230 V, LÊ ANTES DE MONTAR',
    '  A ligação elétrica deve ser feita por quem tenha conhecimentos para isso, com a ficha desligada.',
    '  • Casquilho E14 de plástico com marcação CE, de duplo isolamento (classe II), com tubo roscado M10x1 de plástico (15 mm ou mais).',
    '  • Só lâmpada LED E14, no máximo 6 W. Nunca incandescente nem halogéneo: aquecem e amolecem o plástico.',
    '  • Cabo de 2 condutores com bainha (H03VVH2-F 2 x 0,75 mm² ou superior), com interruptor e ficha, com marcação CE.',
    '  • Imprime o topo e o abajur em PETG (o PLA amolece perto dos 55 °C).',
    '', 'Ordem:',
    `  1. Passa o cabo pela saída de trás da base e sobe-o pelo centro da base, ${pecas} e do topo.`,
    '  2. Prende o cabo à barra da saída, por baixo da base, com uma braçadeira: um puxão no cabo não pode chegar ao casquilho.',
    '  3. Liga o casquilho; põe o abajur em cima do topo, passa o tubo M10 pelos dois furos e aperta a porca por dentro do topo.',
    `  4. Dá ao cabo volta e meia para a esquerda e enrosca o topo na ${ultima}: o cabo fica direito quando aperta. Os fios nunca podem ficar acessíveis.`,
    '  5. Imprime a base com 100 % de enchimento (ou dá-lhe peso) e confirma que o candeeiro não tomba com um toque no abajur.',
    '  6. Verifica que nada aquece ao fim de 1 hora ligado.',
    '', '  Para vender: um candeeiro a 230 V é um aparelho elétrico e precisa de marcação CE feita por quem o põe à venda.'];

/** Instruções (LEIA-ME) de cada modelo. */
export function guiaBordadoContas(gerador, p, r) {
  const L = [];
  if (gerador === GERADOR_CONTAS) {
    L.push('Contas com letras', '', `  ${r.info.texto}`, '', 'Impressão: sem suportes, cada peça na posição em que vem.');
    if (r.semAms) L.push('  Imprime as letras à parte, noutra cor, e cola-as nas covas da frente das contas.');
    if (String(p.usar ?? 'Candeeiro').startsWith('Candeeiro')) L.push(...guiaRosca('contas'));
    else L.push('Montagem: as contas encaixam umas nas outras pelo hexágono, com as letras para a frente.', '  Uma gota de cola em cada encaixe deixa o conjunto firme.');
    if (String(p.usar ?? 'Candeeiro').startsWith('Candeeiro')) L.push(...guiaEletrica('das contas', 'última conta'));
  } else if (gerador === GERADOR_CANDEEIRO) {
    L.push('Candeeiro modular', '', `  ${r.info.texto}`, '', 'De baixo para cima:', ...r.info.pecas.map((n, i) => `  ${i + 1}. ${n}`), '',
      'Impressão: sem suportes, cada peça na posição em que vem (a rosca saliente para cima).');
    if (r.info.abajur) {
      const { efeito, forma, nome } = r.info.abajur;
      L.push(`Abajur: ${forma.toLowerCase()}, ${efeito === 'Nome luminoso' ? `com o nome «${nome}» a brilhar` : efeito.toLowerCase()}. Imprime com a aranha (os quatro braços) na mesa, num PETG branco ou translúcido.`);
      if (efeito === 'Nome luminoso') L.push('  As letras têm 0,8 mm e o resto da parede 2,2 mm: imprime com 100 % de enchimento, para se notar bem a diferença com a luz acesa.');
    }
    if (r.semAms) L.push('  As linhas e os gomos das bolas vêm gravados: pinta-os com um marcador acrílico.', '  As letras vêm à parte: imprime-as noutra cor e cola-as nas covas.');
    L.push(...guiaRosca('peças'), '  Podem trocar de ordem, e servem também as contas com letras do pp3d.pt feitas para candeeiro, com a mesma folga.');
    L.push(...guiaEletrica('das peças', 'última peça'));
  } else {
    const n = { etiqueta: 'Etiqueta para bordar', moldura: 'Moldura de parede para ponto cruz' }[p.produto] ?? 'Porta-chaves para ponto cruz';
    L.push(n, '', `  ${r.info.texto}`, '', 'Impressão: sem suportes, camada de 0,2 mm, as peças como vêm (a grelha deitada).');
    if (r.semAms && p.produto === 'etiqueta') L.push(`  Troca de cor (Color Change / Pause / M600) aos ${r.info.trocaZ.toFixed(2).replace('.', ',')} mm para o texto e o rebordo.`);
    if (r.semAms && p.produto === 'moldura') L.push('  Troca de cor (opcional) aos 6,00 mm: o floreado sai todo na segunda cor.');
    L.push('Bordar: cada cruz ocupa 4 furos, como no tecido Aida. Usa uma agulha de ponta redonda.');
    if (p.produto === 'moldura') L.push('Montar: a grelha bordada entra por trás e fica presa nas quatro linguetas (com uma gota de cola em cada canto fica definitiva).', 'Pendurar: furo de fechadura atrás, em cima, para um prego ou parafuso com cabeça até 8 mm.');
    else if (p.produto !== 'etiqueta') L.push('Montar: a grelha bordada entra pela frente e fica apertada nas nervuras. Se ficar larga, uma gota de cola em cada canto.');
    else L.push('Remata as linhas por trás, rentes à etiqueta. O furo de cima é para a fita.');
  }
  return ['pp3d.pt', '', ...L, ''].join('\r\n');
}
