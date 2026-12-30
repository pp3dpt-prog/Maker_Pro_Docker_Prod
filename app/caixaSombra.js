/**
 * Caixa de Sombra (generation_schema.engine/gerador = "caixa-sombra") — partilhado TAL E QUAL
 * entre o backend (app/caixaSombra.js) e o site (lib/caixaSombra.js).
 *
 * Imagem → silhueta → quatro paredes cujo recorte, com uma luz pequena no centro, projeta a figura
 * grande na parede da sala. Peças: 4 paredes (deitadas), base de pendurar, haste dos LEDs,
 * separador (cada LED ilumina só a sua parede, senão a sombra sai dupla nas diagonais) e, à frente, uma tampa (opcional) com o pedaço do desenho que a caixa tapa.
 * Eixos: parede da sala em z=0, x para a direita, y para cima, luz em (0,0,h). Tudo em mm.
 */
import earcut from 'earcut';

export const ENGINE_SOMBRA = 'caixa-sombra';
export const LADO_MAX = 640;                      // a imagem enviada já vem reduzida a isto pelo site
export const PADRAO_SOMBRA = {
  tamanho: 380, largura: 170, altura: 170, luz: 130, pos_x: 50, pos_y: 50,
  limiar: 50, suavizar: 1, espessura: 1.6, ponte: 1.6, inverter: 0, alimentacao: 'USB', tampa: 1,
};
const LIMITES = { tamanho: [200, 900], largura: [80, 220], altura: [80, 220], luz: [70, 160], pos_x: [0, 100], pos_y: [0, 100], limiar: [2, 98], suavizar: [0, 8], espessura: [1.2, 3], ponte: [1, 4] };
export function normalizarSombra(p = {}) {
  const r = { inverter: p.inverter ? 1 : 0, alimentacao: p.alimentacao === 'Pilhas' ? 'Pilhas' : 'USB', tampa: [0, false, '0', 'false'].includes(p.tampa) ? 0 : 1 };
  for (const [k, [a, b]] of Object.entries(LIMITES)) { const v = Number(p[k] ?? PADRAO_SOMBRA[k]); r[k] = Math.max(a, Math.min(b, Number.isFinite(v) ? v : PADRAO_SOMBRA[k])); }
  return r;
}

/** Píxeis RGBA → escuro (0..1), com o limiar de Otsu e a deteção de fundo escuro como sugestões. */
export function lerImagem({ data: d, w, h }) {
  const n = w * h, a = new Float32Array(n), H = new Float64Array(256);
  let tr = 0;
  for (let i = 0; i < n; i++) if (d[i * 4 + 3] < 40) tr++;
  const alfa = tr > n * 0.03;                     // com transparência, a silhueta é o recorte
  for (let i = 0; i < n; i++) { a[i] = alfa ? d[i * 4 + 3] / 255 : 1 - (0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]) / 255; H[Math.max(0, Math.min(255, a[i] * 255 | 0))]++; }
  let sum = 0, wb = 0, sb = 0, bm = -1, t0 = 0, t1 = 0;
  H.forEach((v, i) => { sum += v * i; });
  for (let i = 0; i < 255; i++) {
    wb += H[i]; if (!wb || wb === n) continue; sb += i * H[i];
    const m = wb * (n - wb) * (sb / wb - (sum - sb) / (n - wb)) ** 2;
    if (m > bm * 1.0000001) { bm = m; t0 = t1 = i; } else if (m >= bm * 0.9999999) t1 = i;
  }
  const t = (t0 + t1) / 510; let e = 0, q = 0;
  const borda = (k) => { q++; if (a[k] > t) e++; };
  for (let i = 0; i < w; i++) { borda(i); borda((h - 1) * w + i); }
  for (let j = 0; j < h; j++) { borda(j * w); borda(j * w + w - 1); }
  return { a, w, h, limiar: alfa ? 50 : Math.max(2, Math.min(98, Math.round(t * 100))), inverter: !alfa && e > q / 2 ? 1 : 0 };
}

/** Silhueta recortada à figura e suavizada; null se não houver nada. */
export function mascaraSombra({ a, w, h }, params) {
  const p = normalizarSombra(params), t = p.limiar / 100, on = (k) => (a[k] > t) !== !!p.inverter, pad = 10;
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (on(j * w + i)) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
  if (x1 <= x0 || y1 <= y0) return null;
  const W = x1 - x0 + 1 + 2 * pad, H = y1 - y0 + 1 + 2 * pad; let o = new Float32Array(W * H);
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) if (on(j * w + i)) o[(j - y0 + pad) * W + i - x0 + pad] = 1;
  for (let k = 0; k <= p.suavizar; k++) for (const s of [1, W]) { const n = o.slice(); for (let i = W; i < o.length - W; i++) n[i] = (o[i - s] + 2 * o[i] + o[i + s]) / 4; o = n; }
  return { d: o, w: W, h: H, big: Math.max(W, H) - 2 * pad };
}
/** Medidas internas usadas pela geometria, a partir dos parâmetros do modelo. */
export function medidas(M, params) {
  const p = normalizarSombra(params);
  return { ax: p.largura / 2, ay: p.altura / 2, h: p.luz, t: p.espessura, bridge: p.ponte, tampa: p.tampa, mm: p.tamanho / M.big, cx: p.pos_x / 100 * M.w, cy: p.pos_y / 100 * M.h };
}
/** Posição da caixa (em %) com menos zonas soltas. */
export function melhorPosicao(M, params) { const [x, y] = best(M, medidas(M, params)); return { pos_x: Math.round(x / M.w * 1000) / 10, pos_y: Math.round(y / M.h * 1000) / 10 }; }

/** Tudo o que o site mostra e o servidor descarrega. */
export function construirSombra(M, params) {
  const p = medidas(M, params), { walls, parts } = build(M, p), avisos = [];
  let claro = 0, n = 0;
  for (let y = -p.ay; y <= p.ay; y += 4) for (let x = -p.ax; x <= p.ax; x += 4) { n++; if (sample(M, p, x, y) < 0.5) claro++; }
  if (walls.some((w) => w.clipped)) avisos.push('A sombra é grande demais para esta caixa e fica cortada: diminui a sombra ou aumenta a caixa.');
  if (Math.max(M.w, M.h) * p.mm > 5.8 * Math.min(p.ax, p.ay)) avisos.push('A caixa é pequena para uma sombra deste tamanho e as pontas ficam desfocadas: aumenta a caixa ou diminui a sombra.');
  if (!p.tampa && claro / n > 0.25) avisos.push('A caixa sai para fora da figura e tapa zonas claras: diminui-a, muda a posição ou usa a tampa frontal.');
  if (normalizarSombra(params).alimentacao === 'Pilhas' && (p.ay < 65 || p.ax < 32)) avisos.push('O suporte de 3 pilhas AA precisa de uma caixa com pelo menos 130 mm de altura.');
  return { p, walls, parts, avisos, pontes: walls.reduce((s, w) => s + w.bridges, 0), maior: Math.max(...parts.flatMap((q) => q.size)) };
}

export function guiaSombra(r, params) {
  const q = normalizarSombra(params), pil = q.alimentacao === 'Pilhas', f = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  return ['pp3d.pt — Caixa de Sombra', '', `Sombra: ${f(q.tamanho / 10)} cm no maior lado | Caixa: ${f(q.largura)} × ${f(q.altura)} mm`, '',
    'IMPRIMIR', '- Paredes: deitadas, em preto opaco, 100% de enchimento, sem suportes.', '- Base: como vem no ficheiro.', '- Haste: deitada, de preferência em PETG por causa do calor dos LEDs.',
    '- Separador: com a chapa na mesa, em preto opaco, 100% de enchimento. É ele que evita a sombra dupla.',
    ...(r.p.tampa ? ['- Tampa: com a frente virada para a mesa, como vem no ficheiro, em branco. O desenho (tampa_desenho.stl) vai em preto, embutido nos primeiros 0,6 mm.',
      '  Com troca automática de cores: abre os dois ficheiros juntos, como um só objeto com duas partes.',
      '  Com uma só cor de cada vez: imprime os dois ficheiros em separado e cola o desenho no rebaixo da frente da tampa. Lixa a borda se ficar justo.',
      '  O desenho aparece espelhado no programa de impressão. É mesmo assim: fica direito visto de frente.'] : []), '',
    'LUZ (5 V)', `- 4 LEDs brancos 2835 de 0,2 W em paralelo, cada um com a sua resistência de ${pil ? 22 : 33} ohm, 1/4 W.`,
    pil ? '- Suporte de 3 pilhas AA com interruptor, no fundo da caixa, abaixo da haste. Nunca 4 pilhas alcalinas.' : '- Cabo USB: vermelho é +, preto é -. Isola os fios de dados.',
    '- Não uses fita LED: a luz tem de vir de um ponto pequeno para a sombra ficar nítida.', '',
    'MONTAR', `1. Cola um LED em cada uma das 4 faces da ponta da haste, virado para fora, com o centro a ${f(r.p.h - GROOVE)} mm do pé.`,
    '2. Leva os fios pela calha e encaixa a haste na base, com a calha virada para cima, para o lado aberto do casquilho.',
    '3. Passa o cabo pela abertura da parede de baixo e só depois o soldas.',
    '4. Testa a luz antes de colar. Cola as paredes nos rasgos da base. Entalhes no pé: 1 cima, 2 direita, 3 baixo, 4 esquerda.',
    '   Os entalhes ficam do lado esquerdo nas paredes de cima e de baixo, e em cima nas laterais.',
    '5. Encaixa o separador na ponta da haste, com as palas viradas para a base, a passar entre os LEDs e a apontar para os cantos da caixa.',
    '   A chapa fica logo acima dos LEDs, sem lhes tocar. Cada LED deve iluminar só a parede que tem à frente.',
    '6. Pendura a caixa em dois parafusos com cabeça até 8 mm.',
    ...(r.p.tampa ? ['7. Encaixa a tampa na ponta da haste e alinha-a com os lados da caixa e com a sombra, vista de frente a 2 ou 3 metros. Só depois a colas.'] : []), ''].join('\r\n');
}

// ── Geometria ──
const BASE = 5, GROOVE = 2, RIM = 8, LIP = 2.4, STEP = 0.4, SMAX = 4.6;
// tampa: folga acima da luz, espessura, altura do desenho embutido, casquilho e distância de quem olha
const FOLGA = 10, TAMPA = 2, EMBUTIDO = 0.6, CASQ = 5, OLHAR = 2500;
// LEDs: distância da face ao centro da haste. Separador: altura do topo acima da luz, chapa, e palas
const LED = 2.8, SEP = 5, CHAPA = 1.2, PALA = 16, PALA_E = 1, FUNDO1 = 11, FUNDO2 = 20;
const SIDES = ['cima', 'direita', 'baixo', 'esquerda'];

// M: {d:Float32Array 0..1 (1 = sombra), w, h}; p.mm = mm de sombra por pixel; p.cx/cy = centro da caixa em px
export const sample = (M, p, X, Y) => {
  const x = p.cx + X / p.mm - .5, y = p.cy - Y / p.mm - .5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
  const g = (i, j) => i < 0 || j < 0 || i >= M.w || j >= M.h ? 0 : M.d[j * M.w + i];
  return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
};

// comprimento da parede: cima/baixo tapam os topos das laterais
const wallLen = (p, s) => s % 2 ? 2 * p.ay - p.t - .2 : 2 * p.ax + p.t;

function wall(M, p, s) {
  const L = wallLen(p, s), a = s % 2 ? p.ax : p.ay, sg = s < 2 ? 1 : -1, cap = p.h * (1 - 1 / SMAX);
  const at = (u, z) => { const k = p.h / (p.h - z), q = sg * (LED + (a - LED) * k); return s % 2 ? sample(M, p, q, u * k) : sample(M, p, u * k, q); };
  const nu = Math.round(L / STEP) + 1, du = L / (nu - 1);
  let top = RIM, clipped = false;
  for (let z = cap; z > RIM; z -= STEP) { let hit = false; for (let i = 0; i < nu; i++) if (at(-L / 2 + i * du, z) > .5) { hit = true; break; } if (hit) { top = z; break; } }
  if (top > cap - STEP * 1.5) clipped = true;
  top = Math.min(cap, top + 1);
  const nz = Math.round((top - GROOVE) / STEP) + 1, dz = (top - GROOVE) / (nz - 1);
  const f = new Float32Array(nu * nz), U = i => -L / 2 + i * du, Z = j => GROOVE + j * dz;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) f[j * nu + i] = Z(j) <= RIM ? .5 : at(U(i), Z(j)) - .5;
  const bridges = connect(f, nu, nz, du, dz, p.bridge);
  // marcas de montagem no encaixe (1 a 4 entalhes) e passagem do cabo na parede de baixo
  const cut = (u0, u1, z1) => { for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) if (U(i) > u0 && U(i) < u1 && Z(j) < z1) f[j * nu + i] = -.5; };
  if (s === 2) { for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) if (Math.abs(U(i)) < 7 && Z(j) < 12) f[j * nu + i] = .5; cut(-2.6, 2.6, 9); }
  for (let k = 0; k <= s; k++) { const c = (L / 2 - 8 - 4 * k) * (s % 2 ? 1 : -1); cut(c - 1, c + 1, 4); }
  return { s, L, a, sg, f, nu, nz, du, dz, top, clipped, bridges };
}

function label(on, w, h) {
  const lab = new Int32Array(w * h), st = [], area = [0]; let n = 0;
  for (let k = 0; k < on.length; k++) if (on[k] && !lab[k]) {
    lab[k] = ++n; st.push(k); let c = 0;
    while (st.length) { const q = st.pop(), x = q % w; c++; for (const r of [x ? q - 1 : -1, x < w - 1 ? q + 1 : -1, q - w, q + w]) if (r >= 0 && r < on.length && on[r] && !lab[r]) { lab[r] = n; st.push(r); } }
    area.push(c);
  }
  return { lab, area, n };
}

// liga à base todas as zonas soltas com tiras finas e apaga migalhas
function connect(f, w, h, du, dz, bw) {
  const N = w * h, er = new Uint8Array(N);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; er[k] = f[k] > 0 && (!i || f[k - 1] > 0) && (i === w - 1 || f[k + 1] > 0) && (!j || f[k - w] > 0) && (j === h - 1 || f[k + w] > 0) ? 1 : 0; }
  const { lab, area } = label(er, w, h), root = new Uint8Array(N), rid = lab[0];
  const minA = 5 / (du * dz), todo = new Set();
  area.map((a, i) => [a, i]).filter(([a, i]) => i && i !== rid && a > minA).sort((a, b) => b[0] - a[0]).slice(0, 60).forEach(([, i]) => todo.add(i));
  for (let k = 0; k < N; k++) root[k] = lab[k] === rid ? 1 : 0;
  let count = 0;
  while (todo.size) {
    const src = new Int32Array(N).fill(-1); let q = [];
    for (let k = 0; k < N; k++) if (root[k]) { src[k] = k; q.push(k); }
    let hit = -1;
    for (let i = 0; i < q.length && hit < 0; i++) { const k = q[i], x = k % w; for (const r of [x ? k - 1 : -1, x < w - 1 ? k + 1 : -1, k - w, k + w]) if (r >= 0 && r < N && src[r] < 0) { src[r] = src[k]; if (todo.has(lab[r])) { hit = r; break; } q.push(r); } }
    if (hit < 0) break;
    const A = src[hit], x1 = A % w * du, y1 = (A / w | 0) * dz, x2 = hit % w * du, y2 = (hit / w | 0) * dz, dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
    if (Math.sqrt(l2) > 1.6) count++;
    for (let j = Math.max(0, Math.floor((Math.min(y1, y2) - 3) / dz)); j < h && j * dz < Math.max(y1, y2) + 3; j++) for (let i = Math.max(0, Math.floor((Math.min(x1, x2) - 3) / du)); i < w && i * du < Math.max(x1, x2) + 3; i++) {
      const px = i * du, py = j * dz, t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2)), d = Math.hypot(px - x1 - t * dx, py - y1 - t * dy), v = Math.max(-.5, Math.min(.5, (bw / 2 - d) / STEP * .5));
      if (v > f[j * w + i]) f[j * w + i] = v;
    }
    const id = lab[hit]; todo.delete(id); for (let k = 0; k < N; k++) if (lab[k] === id) root[k] = 1;
  }
  const on = new Uint8Array(N); for (let k = 0; k < N; k++) on[k] = f[k] > 0 ? 1 : 0;
  const l = label(on, w, h).lab; for (let k = 0; k < N; k++) if (on[k] && l[k] !== l[0]) f[k] = -.5;
  return count;
}

// contornos (marching squares) com a borda exata do retângulo
function contours(W) {
  const { f, nu, nz, du, dz } = W, w = nu + 2, h = nz + 2;
  const V = (i, j) => { if (!i || !j || i === w - 1 || j === h - 1) return -.5; const v = f[(j - 1) * nu + i - 1]; return Math.abs(v) < .02 ? (v < 0 ? -.02 : .02) : v; };
  const X = i => Math.max(0, Math.min(nu - 1, i - 1)) * du, Y = j => Math.max(0, Math.min(nz - 1, j - 1)) * dz;
  const next = new Map(), pt = new Map();
  const eH = (i, j) => { const k = (j * w + i) * 2; if (!pt.has(k)) { const a = V(i, j), b = V(i + 1, j), t = a / (a - b); pt.set(k, [X(i) + (X(i + 1) - X(i)) * t, Y(j)]); } return k; };
  const eV = (i, j) => { const k = (j * w + i) * 2 + 1; if (!pt.has(k)) { const a = V(i, j), b = V(i, j + 1), t = a / (a - b); pt.set(k, [X(i), Y(j) + (Y(j + 1) - Y(j)) * t]); } return k; };
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
    const c = (V(i, j) > 0) | (V(i + 1, j) > 0) << 1 | (V(i + 1, j + 1) > 0) << 2 | (V(i, j + 1) > 0) << 3; if (!c || c === 15) continue;
    const B = () => eH(i, j), T = () => eH(i, j + 1), L = () => eV(i, j), R = () => eV(i + 1, j), go = (a, b) => next.set(a, b);
    // sólido à esquerda do sentido de marcha
    switch (c) { case 1: go(B(), L()); break; case 2: go(R(), B()); break; case 3: go(R(), L()); break; case 4: go(T(), R()); break; case 5: go(B(), L()); go(T(), R()); break; case 6: go(T(), B()); break; case 7: go(T(), L()); break; case 8: go(L(), T()); break; case 9: go(B(), T()); break; case 10: go(R(), B()); go(L(), T()); break; case 11: go(R(), T()); break; case 12: go(L(), R()); break; case 13: go(B(), R()); break; case 14: go(L(), B()); }
  }
  const loops = [];
  while (next.size) { let k = next.keys().next().value; const l = []; while (next.has(k)) { l.push(pt.get(k)); const n = next.get(k); next.delete(k); k = n; } const s = simplify(l); if (s.length > 2 && Math.abs(area(s)) > .3) loops.push(s); }
  return loops;
}
function simplify(l) {
  let r = l.filter((p, i) => { const q = l[(i + 1) % l.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4; });
  for (let pass = 0; pass < 4; pass++) { const o = []; for (let i = 0; i < r.length; i++) { const a = o.length ? o[o.length - 1] : r[r.length - 1], b = r[i], c = r[(i + 1) % r.length], d = Math.hypot(c[0] - a[0], c[1] - a[1]); const e = d ? Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / d : 9; if (e < .012 && i % 2 === pass % 2) continue; o.push(b); } r = o; }
  // pontos a mais em linha reta: o earcut salta-os e as faces deixavam de bater certo com os lados
  for (let n = 0; n !== r.length && r.length > 3;) { n = r.length; for (let i = 0; i < r.length && r.length > 3;) { const a = r[(i + r.length - 1) % r.length], b = r[i], c = r[(i + 1) % r.length]; if (Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) < 1e-9) r.splice(i, 1); else i++; } }
  return r;
}
const area = l => { let s = 0; for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const inside = (p, l) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const a = l[i], b = l[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

// extrude contornos (exteriores anti-horários, furos horários) entre z0 e z1
function extrude(loops, z0, z1, out) {
  const outer = loops.filter(l => area(l) > 0), holes = loops.filter(l => area(l) < 0);
  const g = outer.map(o => ({ o, h: [], a: area(o) }));
  for (const h of holes) { const c = g.filter(x => inside(h[0], x.o)).sort((a, b) => a.a - b.a)[0]; if (c) c.h.push(h); }
  for (const { o, h } of g) {
    const rings = [o, ...h], flat = [], hi = []; rings.forEach((r, i) => { if (i) hi.push(flat.length / 2); r.forEach(p => flat.push(p[0], p[1])); });
    const T = earcut(flat, hi), P = i => [flat[2 * i], flat[2 * i + 1]];
    for (let i = 0; i < T.length; i += 3) {
      let a = P(T[i]), b = P(T[i + 1]), c = P(T[i + 2]); if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0) [b, c] = [c, b];
      out.push(a[0], a[1], z1, b[0], b[1], z1, c[0], c[1], z1, a[0], a[1], z0, c[0], c[1], z0, b[0], b[1], z0);
    }
    for (const r of rings) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; out.push(a[0], a[1], z0, b[0], b[1], z0, b[0], b[1], z1, a[0], a[1], z0, b[0], b[1], z1, a[0], a[1], z1); }
  }
  return out;
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const rev = l => l.slice().reverse();

function base(p) {
  const X = p.ax + p.t / 2 + LIP, Y = p.ay + p.t / 2 + LIP, g = p.t / 2 + .15, out = [];
  const R = (x, y) => rect(-x, -y, x, y);
  const key = x => { const l = [], y = p.ay * .55; for (let a = 122; a <= 418; a += 8) l.push([x + 4.2 * Math.cos(a * Math.PI / 180), y + 4.2 * Math.sin(a * Math.PI / 180)]); for (let a = 0; a <= 180; a += 15) l.push([x + 2.2 * Math.cos(a * Math.PI / 180), y + 9 + 2.2 * Math.sin(a * Math.PI / 180)]); return rev(l); };
  const keys = [key(-p.ax * .5), key(p.ax * .5)], c = .15;
  extrude([R(X, Y), ...keys], 0, GROOVE, out);
  extrude([R(X, Y), rev(R(p.ax + g, p.ay + g)), R(p.ax - g, p.ay - g), ...keys, rev(rect(-4 - c, -2 - c, 4 + c, 6 + c))], GROOVE - .05, BASE, out);
  // casquilho em U para a haste; a abertura deixa sair os fios
  const o = 2.6; extrude([[[-4 - c - o, -2 - c - o], [4 + c + o, -2 - c - o], [4 + c + o, 6 + c + o], [2, 6 + c + o], [2, 6 + c], [4 + c, 6 + c], [4 + c, -2 - c], [-4 - c, -2 - c], [-4 - c, 6 + c], [-2, 6 + c], [-2, 6 + c + o], [-4 - c - o, 6 + c + o]]], BASE - .05, 15, out);
  return out;
}
// haste impressa deitada: X = altura, Y = largura, Z = profundidade
function stem(p) {
  const H = p.h - GROOVE, out = [];
  extrude([rect(0, 0, H - 12, 2.2)], 0, 8, out); extrude([rect(0, 5.8, H - 12, 8)], 0, 8, out);
  extrude([rect(0, 2, H - 12, 6)], 0, 2, out); extrude([rect(H - 22, 1.99, H + (p.tampa ? FOLGA : SEP) - .5, 6.01)], 0, 4, out);
  return out;
}

// palas em planta: do canto da haste para o canto da caixa. A parte de baixo começa já fora do corpo da haste.
function palas(p) {
  const l = Math.hypot(p.ax, p.ay), dx = p.ax / l, dy = p.ay / l, o = [];
  for (const sx of [1, -1]) for (const sy of [1, -1]) {
    const em = d => [sx * (2.3 + dx * d), sy * (2.3 + dy * d)], fora = Math.min((4.9 - 2.3) / dx, ((sy > 0 ? 6.9 : 2.9) - 2.3) / dy);
    o.push({ a: em(0), m: em(Math.min(PALA - 2, fora)), b: em(PALA) });
  }
  return o;
}
// separador impresso com a chapa na mesa: encaixa na ponta da haste, por cima dos LEDs, com as palas entre eles
function separador(p) {
  const P = palas(p), X = Math.abs(P[0].b[0]) + 1, Y = Math.abs(P[0].b[1]) + 1, out = [];
  const pala = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [(b[1] - a[1]) / l * PALA_E / 2, -(b[0] - a[0]) / l * PALA_E / 2], r = [[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]].map(([x, y]) => [X - x, y + Y]); return area(r) > 0 ? r : rev(r); };
  extrude([rect(0, 0, 2 * X, 2 * Y), rev(rect(X - 2.1, Y - 2.1, X + 2.1, Y + 2.1))], 0, CHAPA, out);
  extrude(P.map(q => pala(q.a, q.b)), CHAPA - .05, SEP + FUNDO1, out);
  extrude(P.map(q => pala(q.m, q.b)), SEP + FUNDO1 - .05, SEP + FUNDO2, out);
  return { name: 'separador', tris: out, size: [2 * X, 2 * Y, SEP + FUNDO2], place: (x, y, z) => [X - x, y - Y, p.h + SEP - z], up: 1.7 };
}

/** Metade da largura e da altura que a tampa cobre na parede, vista de frente. */
export const janela = p => [p.ax + p.t / 2 + LIP, p.ay + p.t / 2 + LIP];
// tampa impressa com a frente na mesa (x espelhado). É um pouco menor do que a zona que tapa, porque
// está mais perto de quem olha do que a parede: assim o desenho continua a sombra à distância OLHAR.
function lid(M, p) {
  const s = 1 - (p.h + FOLGA + TAMPA) / OLHAR, [X, Y] = janela(p).map(v => v * s), nu = Math.round(2 * X / STEP) + 1, nz = Math.round(2 * Y / STEP) + 1, du = 2 * X / (nu - 1), dz = 2 * Y / (nz - 1);
  const f = new Float32Array(nu * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) f[j * nu + i] = sample(M, p, (X - i * du) / s, (j * dz - Y) / s) - .5;
  const g = { nu, nz, du, dz }, preto = extrude(contours({ ...g, f }), 0, EMBUTIDO, []), branco = extrude(contours({ ...g, f: f.map(v => -v) }), 0, EMBUTIDO + .05, []);
  const q = r => rect(X - r, Y - r, X + r, Y + r);
  extrude([rect(0, 0, 2 * X, 2 * Y)], EMBUTIDO, TAMPA, branco); extrude([q(4.2), rev(q(2.1))], TAMPA - .05, TAMPA + CASQ, branco);
  const comum = { place: (x, y, z) => [X - x, y - Y, p.h + FOLGA + TAMPA - z], up: 2.4 };
  return [{ name: 'tampa', tris: branco, size: [2 * X, 2 * Y, TAMPA + CASQ], ...comum }, ...(preto.length ? [{ name: 'tampa-desenho', tris: preto, size: [2 * X, 2 * Y, EMBUTIDO], ...comum }] : [])];
}

function build(M, p) {
  const walls = SIDES.map((_, s) => wall(M, p, s));
  const parts = walls.map(W => ({ name: 'parede-' + SIDES[W.s], tris: extrude(contours(W), 0, p.t, []), size: [W.L, W.top - GROOVE, p.t],
    place: (x, y, z) => { const u = x - W.L / 2, n = W.sg * (W.a - p.t / 2 + z), k = y + GROOVE; return W.s % 2 ? [n, u, k] : [u, n, k]; }, dir: [[0, 1], [1, 0], [0, -1], [-1, 0]][W.s] }));
  parts.push({ name: 'base', tris: base(p), size: [2 * p.ax + p.t + 2 * LIP, 2 * p.ay + p.t + 2 * LIP, 15], place: (x, y, z) => [x, y, z] });
  parts.push({ name: 'haste', tris: stem(p), size: [p.h + (p.tampa ? FOLGA : SEP) - 2.5, 8, 8], place: (x, y, z) => [y - 4, z - 2, x + GROOVE], up: 1 });
  parts.push(separador(p));
  if (p.tampa) parts.push(...lid(M, p));
  return { walls, parts };
}

// luz real de 4 LEDs (um em cada face da haste) para cada ponto da parede
export function light(walls, p, X, Y, leds) {
  let I = 0, I0 = 0;
  for (const l of leds) {
    const dx = X - l[0], dy = Y - l[1], n = dx * l[3] + dy * l[4]; if (n <= 0) continue;
    const d2 = dx * dx + dy * dy + l[2] * l[2], w = n * l[2] / (d2 * d2);
    if (l[5] && l[5].some(q => tapa(q, l, dx, dy, p.h))) continue;
    I0 += w;
    const tx = dx ? ((dx > 0 ? p.ax : -p.ax) - l[0]) / dx : 9, ty = dy ? ((dy > 0 ? p.ay : -p.ay) - l[1]) / dy : 9, t = Math.min(tx, ty);
    if (t < 1) {
      const z = l[2] * (1 - t), s = tx < ty ? (dx > 0 ? 1 : 3) : (dy > 0 ? 0 : 2), W = walls[s], u = s % 2 ? l[1] + dy * t : l[0] + dx * t;
      const i = (u + W.L / 2) / W.du, j = (z - GROOVE) / W.dz;
      if (z < BASE) continue;
      if (j <= W.nz - 1) { const a = Math.max(0, Math.min(W.nu - 2, i | 0)), b = Math.min(W.nz - 2, j | 0), k = b * W.nu + a, fx = Math.max(0, Math.min(1, i - a)), fy = j - b; if ((W.f[k] * (1 - fx) + W.f[k + 1] * fx) * (1 - fy) + (W.f[k + W.nu] * (1 - fx) + W.f[k + W.nu + 1] * fx) * fy > 0) continue; }
    }
    I += w;
  }
  return [I, I0];
}
// o raio do LED para a parede bate numa pala?
function tapa(q, l, dx, dy, h) {
  const ex = q.b[0] - q.a[0], ey = q.b[1] - q.a[1], D = dx * ey - dy * ex; if (!D) return false;
  const ux = q.a[0] - l[0], uy = q.a[1] - l[1], t = (ux * ey - uy * ex) / D, s = (ux * dy - uy * dx) / D; if (t <= 0 || t >= 1 || s < 0 || s > 1) return false;
  const z = l[2] * (1 - t), m = Math.hypot(q.m[0] - q.a[0], q.m[1] - q.a[1]) / Math.hypot(ex, ey);
  return z > h - (s < m ? FUNDO1 : FUNDO2);
}
export function leds(p) { const o = [], r = LED, P = palas(p); for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const a of [-.9, -.3, .3, .9]) for (const b of [-.9, .9]) o.push([x * r - y * a, y * r + x * a, p.h + b, x, y, P]); return o; }

// procura a posição da caixa com menos zonas soltas
function best(M, p) {
  const k = Math.max(1, Math.ceil(Math.max(M.w, M.h) / 90)), w = Math.ceil(M.w / k), h = Math.ceil(M.h / k), m = new Uint8Array(w * h), mm = p.mm * k;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) m[j * w + i] = M.d[Math.min(M.h - 1, j * k + (k >> 1)) * M.w + Math.min(M.w - 1, i * k + (k >> 1))] > .5 ? 1 : 0;
  const bx = p.ax / mm, by = p.ay / mm; let bc = Infinity, r = [M.w / 2, M.h / 2];
  for (let cy = 0; cy < h; cy += 2) for (let cx = 0; cx < w; cx += 2) {
    if (!m[cy * w + cx]) continue; let c = 0;
    for (let q = 0; q < 72; q++) {
      const a = q * Math.PI / 36, ca = Math.cos(a), sa = Math.sin(a), e = Math.min(bx / Math.abs(ca || 1e-9), by / Math.abs(sa || 1e-9)); let gap = false;
      for (let d = 1; ; d++) { const x = Math.round(cx + ca * d), y = Math.round(cy + sa * d); if (x < 0 || y < 0 || x >= w || y >= h) { if (d < e) c += (e * e - d * d) * .5; break; } const v = m[y * w + x]; if (d < e) { if (!v) c += d; } else { if (!v) gap = true; else { if (gap) c += d; if (d > e * 2.5) c += d * .25; if (d > e * SMAX * .97) c += 40 * d; } } }
    }
    if (c < bc) { bc = c; r = [(cx + .5) * k, (cy + .5) * k]; }
  }
  return r;
}
