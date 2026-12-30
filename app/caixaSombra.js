/**
 * Caixa de Sombra (generation_schema.engine/gerador = "caixa-sombra") — partilhado TAL E QUAL
 * entre o backend (app/caixaSombra.js) e o site (lib/caixaSombra.js).
 *
 * Imagem → silhueta → quatro paredes cujo recorte, com uma luz pequena no centro, projeta a figura
 * grande na parede da sala. Peças: 4 paredes (deitadas), base de pendurar e a coluna da luz: tubo preto,
 * anel de acrílico transparente (comprado), suporte do LED e tampa. Um só LED, virado para a parede da
 * sala e escondido pela tampa: a luz sai a toda a volta pelo anel. Opcional: painel de fundo com uma imagem.
 * Eixos: parede da sala em z=0, x para a direita, y para cima, luz em (0,0,h). Tudo em mm.
 */
import earcut from 'earcut';

export const ENGINE_SOMBRA = 'caixa-sombra';
export const LADO_MAX = 640;                      // a imagem enviada já vem reduzida a isto pelo site
export const PADRAO_SOMBRA = {
  tamanho: 380, largura: 170, altura: 170, luz: 130, pos_x: 50, pos_y: 50,
  limiar: 50, suavizar: 1, espessura: 1.6, ponte: 1.6, inverter: 0, alimentacao: 'USB',
  fundo: 'Nenhum', fundo_tamanho: 85, fundo_y: 0, fundo_inverter: 0,
};
const LIMITES = { tamanho: [200, 900], largura: [80, 220], altura: [80, 220], luz: [70, 160], pos_x: [0, 100], pos_y: [0, 100], limiar: [2, 98], suavizar: [0, 8], espessura: [1.2, 3], ponte: [1, 4], fundo_tamanho: [30, 150], fundo_y: [-60, 60] };
export function normalizarSombra(p = {}) {
  const r = { inverter: p.inverter ? 1 : 0, alimentacao: ['Pilhas', 'Bateria'].includes(p.alimentacao) ? p.alimentacao : 'USB', fundo: ['Mesma', 'Outra'].includes(p.fundo) ? p.fundo : 'Nenhum', fundo_inverter: p.fundo_inverter ? 1 : 0 };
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
  return { ax: p.largura / 2, ay: p.altura / 2, h: p.luz, t: p.espessura, bridge: p.ponte, bat: p.alimentacao === 'Bateria', mm: p.tamanho / M.big, cx: p.pos_x / 100 * M.w, cy: p.pos_y / 100 * M.h };
}
/** Posição da caixa (em %) com menos zonas soltas. */
export function melhorPosicao(M, params) { const [x, y] = best(M, medidas(M, params)); return { pos_x: Math.round(x / M.w * 1000) / 10, pos_y: Math.round(y / M.h * 1000) / 10 }; }

/** Desenho do painel de fundo: o da sombra ou outra imagem (leitura de lerImagem); null se não houver. */
export function mascaraFundo(M, outra, params) {
  const q = normalizarSombra(params);
  if (q.fundo === 'Mesma') return M;
  return q.fundo === 'Outra' && outra ? mascaraSombra(outra, { limiar: outra.limiar, inverter: outra.inverter ? !q.fundo_inverter : q.fundo_inverter, suavizar: 1 }) : null;
}
/** Onde fica o desenho no painel, para usar com sample(). */
export function medidasFundo(F, p, params) {
  const q = normalizarSombra(params), [X, Y] = p.bat ? meioCaixinha(p) : meioPainel(p), mm = Math.min(2 * X / (F.w - 20), 2 * Y / (F.h - 20)) * q.fundo_tamanho / 100;
  return { X, Y, mm, cx: F.w / 2, cy: F.h / 2 + q.fundo_y / 100 * Y / mm };
}

/** Tudo o que o site mostra e o servidor descarrega. */
export function construirSombra(M, params, F = null) {
  const p = medidas(M, params), avisos = [];
  if (p.bat && (p.ax < 60 || p.ay < 55)) throw Object.assign(new Error('A bateria precisa de uma caixa com pelo menos 120 mm de largura e 110 mm de altura.'), { status: 400 });
  const { walls, parts } = build(M, p);
  if (F || p.bat) {
    const partes = painel(F, p, F && medidasFundo(F, p, params)); parts.push(...partes);
    if (F && partes.length < 2) avisos.push('O desenho não chega a aparecer no painel de fundo: muda o tamanho ou a posição.');
    if (normalizarSombra(params).alimentacao === 'Pilhas') avisos.push('O suporte das pilhas fica por cima do painel e tapa parte da imagem do fundo.');
  }
  let claro = 0, n = 0;
  for (let y = -p.ay; y <= p.ay; y += 4) for (let x = -p.ax; x <= p.ax; x += 4) { n++; if (sample(M, p, x, y) < 0.5) claro++; }
  if (walls.some((w) => w.clipped)) avisos.push('A sombra é grande demais para esta caixa e fica cortada: diminui a sombra ou aumenta a caixa.');
  if (Math.max(M.w, M.h) * p.mm > 5.8 * Math.min(p.ax, p.ay)) avisos.push('A caixa é pequena para uma sombra deste tamanho e as pontas ficam desfocadas: aumenta a caixa ou diminui a sombra.');
  if (claro / n > 0.25) avisos.push('A caixa sai para fora da figura e tapa zonas claras: diminui-a ou muda a posição.');
  if (normalizarSombra(params).alimentacao === 'Pilhas' && (p.ay < 65 || p.ax < 32)) avisos.push('O suporte de 3 pilhas AA precisa de uma caixa com pelo menos 130 mm de altura.');
  return { p, walls, parts, avisos, pontes: walls.reduce((s, w) => s + w.bridges, 0), maior: Math.max(...parts.flatMap((q) => q.size)) };
}

export function guiaSombra(r, params) {
  const q = normalizarSombra(params), pil = q.alimentacao === 'Pilhas', bat = q.alimentacao === 'Bateria', f = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  return ['pp3d.pt — Caixa de Sombra', '', `Sombra: ${f(q.tamanho / 10)} cm no maior lado | Caixa: ${f(q.largura)} × ${f(q.altura)} mm`, '',
    'IMPRIMIR', '- Paredes: deitadas, em preto opaco, 100% de enchimento, sem suportes.', bat ? '- Base e tampa da bateria (ou painel de fundo): como vêm nos ficheiros, em PETG. O carregador aquece e pode amolecer o PLA.' : '- Base: como vem no ficheiro.',
    '- Tubo: de pé, em preto opaco, com aba na primeira camada para não cair.', '- Tampa da luz: com o topo na mesa, em preto opaco, de preferência em PETG por causa do calor do LED.', '- Suporte do LED: deitado, em preto.',
    ...(q.fundo !== 'Nenhum' ? ['- Painel de fundo: com a frente virada para a mesa, como vem no ficheiro. O desenho (fundo_desenho.stl) vai noutra cor, embutido nos primeiros 0,6 mm.',
      '  Com troca automática de cores: abre os dois ficheiros juntos, como um só objeto com duas partes.',
      '  Com uma só cor de cada vez: imprime os dois em separado e cola o desenho no rebaixo da frente do painel. Lixa a borda se ficar justo.',
      '  O desenho aparece espelhado no programa de impressão. É mesmo assim: fica direito visto de frente.'] : []), '',
    'COMPRAR', '- 1 LED branco de 5 mm "chapéu de palha", transparente (não difuso), de 0,5 W.',
    `- 1 resistência de ${bat ? 10 : pil ? 15 : 18} ohm, 1/2 W. Se o teu LED for dos fracos, de 20 mA, usa ${bat ? 56 : pil ? 68 : 100} ohm, 1/4 W.`,
    `- Tubo de acrílico transparente com 10 mm por fora e 8 mm por dentro, cortado a ${f(anel(r.p))} mm.`,
    ...(bat ? ['- 1 bateria LiPo de 3,7 V tamanho 103450 (10 × 34 × 50 mm, cerca de 2000 mAh), COM placa de proteção.',
      '- 1 módulo carregador TP4056 USB-C COM proteção (28 × 17 mm, com saídas B+, B-, OUT+ e OUT-).',
      '- 1 interruptor basculante KCD11 de 10 × 15 mm, 2 pinos. Mede-o antes de imprimir: o furo tem 13,6 × 8,8 mm.'] : [pil ? '- Suporte de 3 pilhas AA com interruptor, para o fundo da caixa. Nunca 4 pilhas alcalinas.' : '- Cabo USB de 5 V: vermelho é +, preto é -. Isola os fios de dados.']), '',
    'MONTAR', '1. Solda fios finos ao LED e a resistência a um deles. A perna mais comprida do LED é o +. Isola tudo.',
    '2. Mete o LED no suporte, com a cabeça a sair para baixo, e passa os dois fios pelos rasgos do suporte.',
    '3. Põe o suporte dentro da tampa, com o LED virado para fora dela, e encaixa o anel de acrílico por baixo, com os fios por dentro. Prende-o com um pingo de cola, sem sujar o acrílico.',
    '   Encosta os fios ao acrílico: assim quase não se notam na sombra.',
    '4. Passa os fios pelo tubo preto e encaixa o anel no topo do tubo, até ao fundo.',
    ...(q.fundo !== 'Nenhum' && !bat ? ['   Passa o cabo pela calha da base e só depois assenta o painel por cima, com os furos de pendurar para cima. Cola-o com uns pingos de cola.'] : []),
    ...(bat ? ['5. Encaixa o tubo na base, com o rasgo do pé virado para baixo, e leva os fios para dentro da caixinha.',
      '   LIGAÇÃO: bateria + ao B+ e bateria - ao B-. OUT+ ao interruptor, do interruptor à resistência e ao + do LED. OUT- ao - do LED.',
      '   Confirma o + e o - com um multímetro antes de ligar a bateria: o módulo não aguenta a troca.',
      '   Prende o módulo no berço do meio, com a ficha virada para a parede de baixo, com cola quente. Mete o interruptor na parede de baixo, por fora, antes de o soldares.',
      '   Prende a bateria do lado esquerdo com fita de dupla face. Não a apertes, dobres nem fures, e isola todas as soldas.',
      '   A tampa da bateria (ou o painel de fundo) é a última peça. Prende-a com fita de dupla face, para poderes trocar a bateria.',
      '   CARREGAR: com a luz apagada, longe de coisas que ardam e sem deixar sozinha. Se a bateria inchar ou aquecer muito, não a uses mais.'] :
      ['5. Encaixa o tubo na base, com o rasgo do pé virado para baixo, e leva o cabo pela calha até sair pela borda de baixo. A calha aceita cabos até 3,8 mm.']),
    '6. Testa a luz antes de colar. Cola as paredes nos rasgos da base. Entalhes no pé: 1 cima, 2 direita, 3 baixo, 4 esquerda.',
    '   Os entalhes ficam do lado esquerdo nas paredes de cima e de baixo, e em cima nas laterais.',
    `7. Pendura a caixa em dois parafusos com cabeça até 8 mm.${bat ? ' Deixa 9 a 12 mm do parafuso fora da parede, a contar com a cabeça.' : ''}`, ''].join('\r\n');
}

// ── Geometria ──
const BASE = 5, GROOVE = 2, RIM = 8, LIP = 2.4, STEP = 0.4, SMAX = 4.6;
// coluna da luz (raios): anel de acrílico, tubo, tampa; DESCE = quanto a tampa desce abaixo da luz; EMISSOR = raio da luz
const ANEL = 5.15, TUBO = 6.35, TAMPA = 6.65, ENCAIXE = 8, DISCO = 0.8, SOBE = 1.2, DESCE = 1.3, EMISSOR = 1.4;
// topo do tubo: tem de ficar abaixo de todos os raios que saem por cima das paredes
const topoTubo = p => p.h - Math.ceil(p.h * TUBO / Math.min(p.ax, p.ay) + 3);
const anel = p => p.h + SOBE - topoTubo(p) + ENCAIXE;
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
  const at = (u, z) => { const k = p.h / (p.h - z), q = sg * a * k; return s % 2 ? sample(M, p, q, u * k) : sample(M, p, u * k, q); };
  const nu = Math.round(L / STEP) + 1, du = L / (nu - 1);
  let top = RIM, clipped = false;
  for (let z = cap; z > RIM; z -= STEP) { let hit = false; for (let i = 0; i < nu; i++) if (at(-L / 2 + i * du, z) > .5) { hit = true; break; } if (hit) { top = z; break; } }
  if (top > cap - STEP * 1.5) clipped = true;
  top = Math.min(cap, top + 1);
  const bat = p.bat && s === 2; if (bat) top = Math.max(top, TETO + PAINEL);
  const nz = Math.round((top - GROOVE) / STEP) + 1, dz = (top - GROOVE) / (nz - 1);
  const f = new Float32Array(nu * nz), U = i => -L / 2 + i * du, Z = j => GROOVE + j * dz;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) f[j * nu + i] = Z(j) <= RIM || (bat && noVao(U(i)) && Z(j) < TETO + PAINEL) ? .5 : at(U(i), Z(j)) - .5;
  const bridges = connect(f, nu, nz, du, dz, p.bridge);
  // marcas de montagem no encaixe (1 a 4 entalhes) e passagem do cabo na parede de baixo
  const cut = (u0, u1, z1) => { for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) if (U(i) > u0 && U(i) < u1 && Z(j) < z1) f[j * nu + i] = -.5; };
  if (s === 2 && !bat) cut(-2.7, 2.7, BASE);
  // com bateria: janelas para a ficha USB-C e para o interruptor
  if (bat) for (const [u, z, a, b] of [[0, 9, 13.5, 7.8], [INTERRUPTOR, 10.35, 13.6, 8.8]]) for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) { const k = j * nu + i; f[k] = Math.min(f[k], Math.max(-.5, Math.min(.5, Math.max(Math.abs(U(i) - u) - a / 2, Math.abs(Z(j) - z) - b / 2) / STEP * .5))); }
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

// ── Bateria: caixinha fechada pousada na base, baixa e recuada para ficar fora do caminho da luz ──
// TETO = altura do interior; VAO = parte que chega à parede de baixo, com o carregador e o interruptor
const TETO = 15, VAO = [-12.1, 30.5], INTERRUPTOR = 20.6;
const noVao = u => u > VAO[0] && u < VAO[1];
const meioCaixinha = p => { const f = (p.h - TETO - PAINEL) / (p.h - RIM); return [(p.ax - p.t / 2) * f - 1, (p.ay - p.t / 2) * f - 1]; };
const caixa = (x, y, x0, y0, x1, y1) => Math.min(x - x0, x1 - x, y - y0, y1 - y);   // distância à borda, positiva por dentro
const planta = (p, x, y, m = 0) => { const [X, Y] = meioCaixinha(p); return Math.max(caixa(x, y, m - X, m - Y, X - m, Y - m), caixa(x, y, VAO[0] + m, -p.ay - 9, VAO[1] - m, 0)); };
function baseBateria(p, X, Y) {
  const nu = Math.round(2 * X / STEP) + 1, nz = Math.round(2 * Y / STEP) + 1, du = 2 * X / (nu - 1), dz = 2 * Y / (nz - 1), ky = p.ay * .55, out = [];
  const camadas = [[GROOVE - .05, BASE], [BASE - .05, 6], [5.95, 8.5], [8.45, TETO]], f = camadas.map(() => new Float32Array(nu * nz));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) {
    const x = i * du - X, y = j * dz - Y, k = j * nu + i, ax = Math.abs(x) - p.ax * .5, r = Math.hypot(ax, y - Math.max(ky, Math.min(ky + 9, y)));
    const fora = planta(p, x, y), parede = Math.max(-planta(p, x, y, 1.6), 6.1 - r), cabeca = r - 4.5;   // à volta dos parafusos há parede
    const berco = caixa(x, y, -10.6, -Y - 9, 10.6, 30.5 - Y), modulo = caixa(x, y, -8.95, -Y - 9, 8.95, 28.5 - Y);
    [Math.min(Math.max(parede, berco), Math.hypot(ax, y - ky) - 4.2, r - 2.2), Math.min(fora, Math.max(parede, berco), cabeca),
      Math.min(fora, Math.max(parede, Math.min(berco, -modulo)), cabeca), Math.min(fora, parede, cabeca)].forEach((v, n) => { f[n][k] = Math.max(-.5, Math.min(.5, v / STEP * .5)); });
  }
  camadas.forEach(([a, b], n) => extrude(contours({ nu, nz, du, dz, f: f[n] }).map(l => l.map(([x, y]) => [x - X, y - Y])), a, b, out));
  return out;
}

function base(p) {
  const X = p.ax + p.t / 2 + LIP, Y = p.ay + p.t / 2 + LIP, g = p.t / 2 + .15, out = [];
  const R = (x, y) => rect(-x, -y, x, y);
  const key = x => { const l = [], y = p.ay * .55; for (let a = 122; a <= 418; a += 8) l.push([x + 4.2 * Math.cos(a * Math.PI / 180), y + 4.2 * Math.sin(a * Math.PI / 180)]); for (let a = 0; a <= 180; a += 15) l.push([x + 2.2 * Math.cos(a * Math.PI / 180), y + 9 + 2.2 * Math.sin(a * Math.PI / 180)]); return rev(l); };
  const keys = [key(-p.ax * .5), key(p.ax * .5)], c = .15;
  // calha do cabo: do tubo até à borda de baixo, tapada pelo painel de fundo quando existe
  const w = 2.7, xi = p.ax + g, yi = p.ay + g, xp = p.ax - g, yp = p.ay - g, rt = TUBO + c, a = Math.asin(w / rt), volta = [];
  for (let k = 0; k <= 64; k++) { const t = -Math.PI / 2 - a - (2 * Math.PI - 2 * a) * k / 64; volta.push([rt * Math.cos(t), rt * Math.sin(t)]); }
  if (p.bat) {
    extrude([R(X, Y), ...keys], 0, GROOVE, out);
    extrude([R(X, Y), rev(R(xi, yi))], GROOVE - .05, BASE, out);
    for (const v of baseBateria(p, xp, yp)) out.push(v);
    return extrude([arco(TUBO + c, TUBO + c + 2.4, 5.4)], GROOVE - .05, TETO, out);
  }
  extrude([R(X, Y), ...keys], 0, 1, out);
  extrude([[[-X, -Y], [-w, -Y], [-w, 0], [w, 0], [w, -Y], [X, -Y], [X, Y], [-X, Y]], ...keys], .95, GROOVE, out);
  extrude([[[-X, -Y], [-w, -Y], [-w, -yi], [-xi, -yi], [-xi, yi], [xi, yi], [xi, -yi], [w, -yi], [w, -Y], [X, -Y], [X, Y], [-X, Y]],
    [[-xp, -yp], [-w, -yp], ...volta, [w, -yp], [xp, -yp], [xp, yp], [-xp, yp]], ...keys], GROOVE - .05, BASE, out);
  // casquilho redondo para o tubo; a abertura, virada para a parede de baixo, deixa sair o cabo
  extrude([arco(TUBO + c, TUBO + c + 2.4, 5.4)], BASE - .05, 16, out);
  return out;
}
// painel de fundo: assenta na base, dentro das paredes, com a frente na mesa (x espelhado) e o desenho embutido.
// Tem os furos de pendurar e o do casquilho; o cabo passa por baixo, na calha da base.
const PAINEL = 1.4, EMBUTIDO = 0.6;
const meioPainel = p => [p.ax - p.t / 2 - .4, p.ay - p.t / 2 - .4];
// Com bateria é a tampa da caixinha: fica mais acima, tapa os furos e pode não ter desenho.
function painel(F, p, m) {
  const [X, Y] = meioPainel(p), z0 = p.bat ? TETO : BASE, nu = Math.round(2 * X / STEP) + 1, nz = Math.round(2 * Y / STEP) + 1, du = 2 * X / (nu - 1), dz = 2 * Y / (nz - 1);
  const livre = new Float32Array(nu * nz), preto = new Float32Array(nu * nz), resto = new Float32Array(nu * nz), ky = p.ay * .55;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) {
    const x = X - i * du, y = j * dz - Y, k = j * nu + i, ax = Math.abs(x) - p.ax * .5;
    const d = p.bat ? Math.min(Math.hypot(x, y) - TUBO - .4, planta(p, x, y)) : Math.min(Math.hypot(x, y) - TUBO - 2.9, Math.hypot(ax, y - ky) - 4.5, Math.hypot(ax, y - Math.max(ky, Math.min(ky + 9, y))) - 2.5);
    const s = F ? sample(F, m, x, y) - .5 : -.5, l = Math.max(-.5, Math.min(.5, d / STEP * .5));
    livre[k] = l; preto[k] = Math.min(s, l); resto[k] = Math.min(-s, l);
  }
  const g = { nu, nz, du, dz }, des = extrude(contours({ ...g, f: preto }), 0, EMBUTIDO, []), pl = extrude(contours({ ...g, f: resto }), 0, EMBUTIDO + .05, []);
  extrude(contours({ ...g, f: livre }), EMBUTIDO, PAINEL, pl);
  const comum = { place: (x, y, z) => [X - x, y - Y, z0 + PAINEL - z], up: .3 };
  const tam = (t, h) => { const v = [1e9, -1e9, 1e9, -1e9]; for (let i = 0; i < t.length; i += 3) { v[0] = Math.min(v[0], t[i]); v[1] = Math.max(v[1], t[i]); v[2] = Math.min(v[2], t[i + 1]); v[3] = Math.max(v[3], t[i + 1]); } return [v[1] - v[0], v[3] - v[2], h]; };
  return [{ name: F ? 'fundo' : 'tampa-bateria', tris: pl, size: tam(pl, PAINEL), ...comum }, ...(des.length ? [{ name: 'fundo-desenho', tris: des, size: tam(des, EMBUTIDO), ...comum }] : [])];
}
const circ = (r, n = 72) => Array.from({ length: n }, (_, i) => [r * Math.cos(i * 2 * Math.PI / n), r * Math.sin(i * 2 * Math.PI / n)]);
// coroa aberta em baixo (−y) com um rasgo de largura l
function arco(r0, r1, l) {
  const lado = (r, n = 64) => { const a = Math.asin(l / 2 / r), i = -Math.PI / 2 + a, f = 1.5 * Math.PI - a; return Array.from({ length: n + 1 }, (_, k) => [r * Math.cos(i + (f - i) * k / n), r * Math.sin(i + (f - i) * k / n)]); };
  return [...lado(r1), ...rev(lado(r0))];
}
const mover = (l, d) => l.map(([x, y]) => [x + d, y + d]);
// tubo de pé: rasgo do cabo no pé, passagem dos fios e, no topo, o encaixe do anel de acrílico
function tubo(p) {
  const H = topoTubo(p) - GROOVE, o = [], T = l => mover(l, TUBO), f = TUBO - 2.2;
  extrude([T(arco(f, TUBO, 5.4))], 0, 11, o);
  extrude([T(circ(TUBO)), T(rev(circ(f)))], 10.95, H - ENCAIXE, o);
  extrude([T(circ(TUBO)), T(rev(circ(ANEL)))], H - ENCAIXE - .05, H, o);
  return { name: 'tubo', tris: o, size: [2 * TUBO, 2 * TUBO, H], place: (x, y, z) => [x - TUBO, y - TUBO, z + GROOVE], up: .6 };
}
// tampa com o topo na mesa: esconde o LED de frente, guarda as pernas dele e prende o suporte contra o anel
function tampaLuz(p) {
  const o = [], T = l => mover(l, TAMPA), z1 = 1.6, z2 = z1 + 6, z3 = z2 + DISCO + SOBE + DESCE;
  extrude([T(circ(TAMPA))], 0, z1, o);
  extrude([T(circ(TAMPA)), T(rev(circ(4.3)))], z1 - .05, z2, o);
  extrude([T(circ(TAMPA)), T(rev(circ(ANEL)))], z2 - .05, z3, o);
  return { name: 'tampa-luz', tris: o, size: [2 * TAMPA, 2 * TAMPA, z3], place: (x, y, z) => [TAMPA - x, y - TAMPA, p.h - DESCE + z3 - z], up: 1.9 };
}
// disco com o furo do LED (corpo de 4,8 mm; a aba fica por trás) e dois rasgos para os fios
function suporteLed(p) {
  const o = [], R = 4.95, r = 2.55, l = .7, e = 3.8, a = Math.asin(l / r), furo = [];
  for (let k = 0; k <= 20; k++) { const t = a + (Math.PI - 2 * a) * k / 20; furo.push([r * Math.cos(t), r * Math.sin(t)]); }
  furo.push([-e, l], [-e, -l]);
  for (let k = 0; k <= 20; k++) { const t = Math.PI + a + (Math.PI - 2 * a) * k / 20; furo.push([r * Math.cos(t), r * Math.sin(t)]); }
  furo.push([e, -l], [e, l]);
  extrude([mover(circ(R), R), mover(rev(furo), R)], 0, DISCO, o);
  return { name: 'suporte-led', tris: o, size: [2 * R, 2 * R, DISCO], place: (x, y, z) => [x - R, y - R, z + p.h + SOBE], up: 1.4 };
}

function build(M, p) {
  const walls = SIDES.map((_, s) => wall(M, p, s));
  const parts = walls.map(W => ({ name: 'parede-' + SIDES[W.s], tris: extrude(contours(W), 0, p.t, []), size: [W.L, W.top - GROOVE, p.t],
    place: (x, y, z) => { const u = x - W.L / 2, n = W.sg * (W.a - p.t / 2 + z), k = y + GROOVE; return W.s % 2 ? [n, u, k] : [u, n, k]; }, dir: [[0, 1], [1, 0], [0, -1], [-1, 0]][W.s] }));
  parts.push({ name: 'base', tris: base(p), size: [2 * p.ax + p.t + 2 * LIP, 2 * p.ay + p.t + 2 * LIP, 16], place: (x, y, z) => [x, y, z] });
  parts.push(tubo(p), tampaLuz(p), suporteLed(p));
  return { walls, parts };
}

// luz real do LED (um disco pequeno virado para a parede da sala) para cada ponto da parede
export function light(walls, p, X, Y, leds) {
  let I = 0, I0 = 0; const topo = topoTubo(p);
  for (const l of leds) {
    const dx = X - l[0], dy = Y - l[1], m2 = dx * dx + dy * dy, w = l[2] / (m2 + l[2] * l[2]) ** 1.5; I0 += w;
    // altura do raio quando passa à distância r do eixo: a tampa corta por cima, o tubo por baixo
    const z = r => { const b = l[0] * dx + l[1] * dy; return l[2] * (1 - (Math.sqrt(b * b - m2 * (l[0] * l[0] + l[1] * l[1] - r * r)) - b) / (m2 || 1e-9)); };
    if (z(ANEL) > p.h - DESCE || z(TUBO) < topo) continue;
    const tx = dx ? ((dx > 0 ? p.ax : -p.ax) - l[0]) / dx : 9, ty = dy ? ((dy > 0 ? p.ay : -p.ay) - l[1]) / dy : 9, t = Math.min(tx, ty);
    if (t < 1) {
      const z = l[2] * (1 - t), s = tx < ty ? (dx > 0 ? 1 : 3) : (dy > 0 ? 0 : 2), W = walls[s], u = s % 2 ? l[1] + dy * t : l[0] + dx * t;
      const i = (u + W.L / 2) / W.du, j = (z - GROOVE) / W.dz;
      if (z < BASE || (p.bat && s === 2 && noVao(u) && z < TETO + PAINEL)) continue;
      if (j <= W.nz - 1) { const a = Math.max(0, Math.min(W.nu - 2, i | 0)), b = Math.min(W.nz - 2, j | 0), k = b * W.nu + a, fx = Math.max(0, Math.min(1, i - a)), fy = j - b; if ((W.f[k] * (1 - fx) + W.f[k + 1] * fx) * (1 - fy) + (W.f[k + W.nu] * (1 - fx) + W.f[k + W.nu + 1] * fx) * fy > 0) continue; }
    }
    I += w;
  }
  return [I, I0];
}
export function leds(p) { const o = [[0, 0, p.h]]; for (const [r, n] of [[.5, 6], [.9, 12]]) for (let i = 0; i < n; i++) o.push([r * EMISSOR * Math.cos(i * 2 * Math.PI / n), r * EMISSOR * Math.sin(i * 2 * Math.PI / n), p.h]); return o; }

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
