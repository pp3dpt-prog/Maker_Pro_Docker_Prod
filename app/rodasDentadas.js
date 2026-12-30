/**
 * Rodas dentadas (15 modelos) — partilhado TAL E QUAL entre o backend (Maker_Pro_Docker_Prod/app/rodasDentadas.js)
 * e o browser (Maker_Pro_Frontend_Prod/lib/rodasDentadas.js). Se mudares um, copia para o outro:
 * é isto que garante que a pré-visualização é a peça descarregada.
 *
 * gerarRodas(params) → {
 *   modelo, pecas: [{ id, nome, ficheiro, qtd, tri, material? }],   // cada peça na posição de impressão (z = 0 na mesa)
 *   montagem(t) → [{ peca, M }],                                    // peças montadas, com a roda 1 rodada t rad (M: 4×4 por colunas)
 *   anima, raio, centro: [x, y], medidas: [texto], avisos: [texto] }
 *
 * Todas as peças são voltas fechadas de anéis (exterior a subir, topo para dentro, furo a descer, fundo
 * para fora): a malha sai sempre fechada, sem uniões nem subtrações.
 *
 * Os dentes são de evolvente (esférica nas cónicas). Nos pares, a ponta de cada dente é aparada no limite
 * de interferência da outra roda, para os pinhões de poucos dentes não prenderem. A coroa e a roda do
 * sem-fim são talhadas pela própria peça com que engrenam (envolvente calculada passo a passo).
 *
 * Sem o parâmetro `modelo` (schema antigo) sai exatamente a malha de scripts/scad/roda_dentada.scad.
 */
import earcut from 'earcut';

export const GERADOR_RODAS = 'rodas-dentadas';
export const isRodaDentada = (p) => !!p && p.roda === 'dentada';
export const COR_RODA = '#F97316';

export const MODELOS = {
  reta: 'Reta', helicoidal: 'Helicoidal', conica: 'Cónica', semfim: 'Sem-fim e roda', cremalheira: 'Cremalheira e pinhão',
  interna: 'Interna (dentes por dentro)', planetaria: 'Planetária', intermedia: 'Intermédia (com rolamento)',
  composta: 'Composta (duas rodas numa peça)', coroa: 'Coroa (dentes de frente)', conicaEspiral: 'Cónica espiral',
  espinha: 'Espinha de peixe', correia: 'Polia para correia dentada', motriz: 'Motriz (roda grande + pinhão)', transparente: 'Transparente',
};

const PI = Math.PI, GR = PI / 180;
const { cos, sin, tan, acos, atan, atan2, sqrt, hypot, abs, min, max, ceil, floor, round } = Math;
const num = (v, d) => (v !== '' && v !== null && v !== undefined && typeof v !== 'boolean' && Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v, d) => (typeof v === 'string' && v !== '' ? v : d);
const lim = (v, a, b) => max(a, min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const rnd = (x) => Math.sign(x) * round(abs(x));      // round() do OpenSCAD
const fmt = (v, c = 2) => v.toLocaleString('pt-PT', { maximumFractionDigits: c });

export function modeloRoda(p) {
  const k = Object.keys(MODELOS).find((i) => MODELOS[i] === p?.modelo);
  if (k) return k;
  const t = str(p?.tipo_dente, 'Reto');
  return t === 'Helicoidal' ? 'helicoidal' : t === 'Espinha de peixe' ? 'espinha' : 'reta';
}

// ── parâmetros ──
function config(p) {
  const modelo = modeloRoda(p), legado = !p.modelo;
  const tipoLivre = str(p.tipo_dente, 'Reto');
  const tipo = legado ? tipoLivre : modelo === 'helicoidal' ? 'Helicoidal' : modelo === 'espinha' ? 'Espinha de peixe'
    : modelo === 'reta' ? 'Reto' : ['intermedia', 'composta', 'motriz', 'transparente'].includes(modelo) ? tipoLivre : 'Reto';
  const pr = str(p.pressao, '20°');
  return {
    modelo, legado, tipo,
    par: str(p.par, 'Só uma roda') === 'Par de rodas' || modelo === 'motriz',
    z1: round(lim(num(p.dentes, 24), 8, 150)), z2: round(lim(num(p.dentes2, 12), 8, 150)),
    porDe: str(p.definir_por, 'Módulo') === 'Diâmetro exterior', De: lim(num(p.diametro_ext, 40), 8, 300),
    modulo: lim(num(p.modulo, 1.5), 0.3, 6), modulo2: lim(num(p.modulo2, 1.5), 0.3, 6), m: 1.5,
    alfa: pr === '14,5°' ? 14.5 : pr === '25°' ? 25 : 20,
    beta: lim(num(p.angulo_helice, 20), 5, 45),
    h: lim(num(p.espessura, 8), 2, 60), h2: lim(num(p.espessura2, 8), 2, 60),
    bl: lim(num(p.folga_dentes, 0.1), 0, 0.5), ff: lim(num(p.folga_furo, 0.2), 0, 0.8),
    cubo: str(p.cubo, 'Sem cubo') === 'Com cubo', cuboD: lim(num(p.cubo_d, 16), 6, 120), cuboH: lim(num(p.cubo_altura, 6), 1, 40),
    raios: str(p.aligeirar, 'Maciça') === 'Com raios', nr: round(lim(num(p.n_raios, 5), 3, 8)),
    ft1: str(p.furo_tipo, 'Redondo'), fd1: lim(num(p.furo_d, 5), 1, 60),
    ft2: str(p.furo_tipo2, 'Redondo'), fd2: lim(num(p.furo_d2, 5), 1, 60),
    parede: lim(num(p.parede_anel, 4), 2, 20),
    nPlan: round(lim(num(p.n_planetas, 3), 2, 6)), porta: str(p.porta_planetas, 'Com porta-planetas') === 'Com porta-planetas',
    nCrem: round(lim(num(p.crem_dentes, 16), 4, 80)), crBase: lim(num(p.crem_base, 6), 2, 40),
    entradas: round(lim(num(p.sf_entradas, 1), 1, 4)), sfD: lim(num(p.sf_diametro, 16), 5, 80), sfL: lim(num(p.sf_comprimento, 30), 8, 150),
    rol: str(p.rolamento, '608 (8 × 22 × 7 mm)'),
    perfil: str(p.perfil_correia, 'GT2 (passo 2 mm)'), larg: lim(num(p.correia_largura, 6), 3, 30),
    zc: round(lim(num(p.correia_dentes, 80), 30, 400)), conj: str(p.correia_conjunto, 'Duas polias e correia'), abas: str(p.abas, 'Dos dois lados'),
  };
}

// ── malha: anéis e costuras ──
const tri = (out, a, b, c) => { out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); };
/** Faixa entre dois anéis (início no ângulo 0, sentido anti-horário); aceitam números de pontos diferentes. Um anel de 1 ponto é um centro. */
function costura(out, A, B) {
  const n = A.length, m = B.length;
  if (n === 1 && m === 1) return;
  let i = 0, j = 0;
  const ni = n === 1 ? 0 : n, nj = m === 1 ? 0 : m;
  while (i < ni || j < nj) {
    const fa = i < ni ? (i + 1) / n : Infinity, fb = j < nj ? (j + 1) / m : Infinity;
    if (fa <= fb + 1e-12) { tri(out, A[i % n], A[(i + 1) % n], B[j % m]); i++; } else { tri(out, A[i % n], B[(j + 1) % m], B[j % m]); j++; }
  }
}
/** Volta fechada: exterior de baixo para cima, topo, furo de cima para baixo, fundo. `saida` (opcional): os mesmos pontos do anel, a começar noutro índice. */
function volta(aneis) {
  const out = [];
  for (let k = 0; k < aneis.length; k++) costura(out, aneis[k].saida || aneis[k], aneis[(k + 1) % aneis.length]);
  return out;
}
const anelPolar = (R, z) => { const n = R.length, a = []; for (let k = 0; k < n; k++) { const t = (2 * PI * k) / n; a.push([R[k] * cos(t), R[k] * sin(t), z]); } return a; };
const circ = (r, z, n = 144) => anelPolar(new Float64Array(n).fill(r), z);

// ── furo (igual ao .scad) ──
const chaveta = (d) => d < 6 ? [1.5, 0.8] : d <= 8 ? [2, 1.0] : d <= 10 ? [3, 1.4] : d <= 12 ? [4, 1.8] :
  d <= 17 ? [5, 2.3] : d <= 22 ? [6, 2.8] : d <= 30 ? [8, 3.3] : d <= 38 ? [10, 3.3] : [12, 3.3];
function furoDims(tipo, d, l, ff) {
  const rc = min((d + ff) / 2, l);
  if (tipo === 'Veio em D') return [rc, rc - max(0.4, 0.1 * d), rc, 0];
  if (tipo === 'Hexagonal') { const af = min((d + ff) / 2, l * cos(30 * GR)); return [af, af, af / cos(30 * GR), 0]; }
  if (tipo === 'Com chaveta') { const xk = min(rc + chaveta(d)[1], l); return [rc, xk, xk, chaveta(d)[0]]; }
  if (tipo === 'Sem furo') return [0, 0, 0, 0];
  return [rc, rc, rc, 0];
}
function raioFuro(th, tipo, fd) {
  const c = cos(th), s = sin(th), rc = fd[0];
  if (tipo === 'Veio em D') return c > 1e-6 ? min(rc, fd[1] / c) : rc;
  if (tipo === 'Hexagonal') { const a = (((th / GR) % 60) + 60) % 60 - 30; return fd[1] / cos(a * GR); }
  if (tipo === 'Com chaveta') return c > 1e-6 ? max(rc, min(fd[1] / c, abs(s) < 1e-9 ? 1e9 : fd[3] / 2 / abs(s))) : rc;
  return rc;
}
/** Maior raio de furo que deixa `marg` mm de parede até ao raio r (nas peças minúsculas, metade do raio). */
const livre = (r, marg) => max(r - marg, r / 2);
const avisaFuro = (c, tipo, d, fd) => { const q = tipo === 'Hexagonal' ? fd[1] : fd[0]; if (tipo !== 'Sem furo' && q < (d + c.ff) / 2 - 0.01) c.avisos?.push(`O furo de ${fmt(d)} mm não cabe: fica com ${fmt(2 * q)} mm.`); };
/** Anéis do topo ao fundo: [cubo] + furo. `ext` = raio livre para o cubo. */
function miolo(c, tipo, d, limite, zTopo, ext, comCubo) {
  const fd = furoDims(tipo, d, limite, c.ff), n = tipo === 'Redondo' || tipo === 'Sem furo' ? 144 : 360;
  const zt = comCubo ? zTopo + c.cuboH : zTopo, a = [];
  avisaFuro(c, tipo, d, fd);
  if (comCubo) { const rh = min(lim(c.cuboD / 2, fd[2] + 1.5, ext), ext); a.push(circ(rh, zTopo), circ(rh, zt)); }
  if (tipo === 'Sem furo') return [...a, [[0, 0, zt]], [[0, 0, 0]]];
  const R = new Float64Array(n); for (let k = 0; k < n; k++) R[k] = raioFuro((2 * PI * k) / n, tipo, fd);
  return [...a, anelPolar(R, zt), anelPolar(R, 0)];
}

// ── evolvente plana ──
const inv = (a) => tan(a) - a;
const psi = (r, rb, base) => base - inv(acos(min(1, rb / r)));
/** Raio do contorno a um desvio angular dl do eixo do dente: f(r) decresce entre r0 e ra. */
function inverter(f, dl, r0, ra) { let lo = r0, hi = ra; for (let it = 0; it < 18; it++) { const q = (lo + hi) / 2; if (f(q) > dl) lo = q; else hi = q; } return (lo + hi) / 2; }
function raioDente(th, z, rb, ra, rf, base) {
  const t = (th * z) / (2 * PI), dl = (abs(t - round(t)) * 2 * PI) / z;
  const r0 = max(rb, rf), pa = max(0, psi(ra, rb, base)), pr = psi(r0, rb, base);
  return dl <= pa ? ra : dl >= pr ? rf : inverter((q) => psi(q, rb, base), dl, r0, ra);
}
const pontosDente = (z) => max(48, ceil(1440 / z));
/** Contorno polar de uma roda exterior (dente 0 centrado em +x). */
function contorno(z, m, alfa, bl, ra, rf) {
  const rp = (m * z) / 2, rb = rp * cos(alfa * GR), base = (PI / 2 - bl / m) / z + inv(alfa * GR), K = pontosDente(z), N = z * K;
  const R = new Float64Array(N); for (let k = 0; k < K; k++) { const r = raioDente((k * 2 * PI) / N, z, rb, ra, rf, base); for (let i = 0; i < z; i++) R[i * K + k] = r; }
  return R;
}
/** Raio máximo da ponta sem tocar abaixo da circunferência de base da outra roda (a = entre-eixos). */
const pontaMax = (z, m, alfa, a) => hypot(((m * z) / 2) * cos(alfa * GR), a * sin(alfa * GR));
const ponta = (z, z2, m, alfa) => min((m * z) / 2 + m, pontaMax(z, m, alfa, (m * (z + z2)) / 2));
/** Fatias de um contorno com hélice. `grelha`: arredondada a passos da grelha, como no .scad; senão é exata e a última fatia traz `saida`. */
function fatias(R, z0, h, tipo, beta, rp, mao, grelha = false) {
  const N = R.length, DT = (2 * PI) / N, hel = tipo === 'Helicoidal', esp = tipo === 'Espinha de peixe';
  const T = hel ? (h * tan(beta * GR)) / rp : esp ? ((h / 2) * tan(beta * GR)) / rp : 0;
  const S = hel ? lim(ceil(T / GR), 2, 60) : esp ? 2 * lim(ceil(T / GR), 1, 30) : 1, a = [];
  for (let s = 0; s <= S; s++) {
    const f = s / S, giro = mao * (hel ? T * f : esp ? T * (1 - abs(2 * f - 1)) : 0), j = rnd(giro / DT);
    if (!grelha) {
      const l = []; for (let k = 0; k < N; k++) { const t = k * DT + giro; l.push([R[k] * cos(t), R[k] * sin(t), z0 + h * f]); }
      if (s === S && j) l.saida = Array.from({ length: N }, (_, k) => l[mod(k - j, N)]);
      a.push(l); continue;
    }
    const Q = new Float64Array(N); for (let k = 0; k < N; k++) Q[k] = R[mod(k - j, N)];
    a.push(anelPolar(Q, z0 + h * f));
  }
  return a;
}

/** Roda cilíndrica completa (cubo, raios, hélice) — o mesmo algoritmo do .scad. `raLim` apara a ponta. */
function malhaRoda(c, z, tipoFuro, dFuro, mao, raLim = Infinity) {
  const { m, h } = c;
  const rp = (m * z) / 2, ra = min(rp + m, raLim), rf = rp - 1.25 * m;
  const O0 = contorno(z, m, c.alfa, c.bl, ra, rf), N = O0.length, DT = (2 * PI) / N;
  const fd = furoDims(tipoFuro, dFuro, c.legado ? rf - 2 : livre(rf, 2), c.ff), semFuro = tipoFuro === 'Sem furo', rmaxF = fd[2];
  avisaFuro(c, tipoFuro, dFuro, fd);
  let rh = c.cubo ? lim(c.cuboD / 2, rmaxF + 1.5, rf - 1) : 0;
  if (c.cubo && !c.legado) rh = min(rh, max(rf - 1, (rmaxF + rf) / 2));
  const ri = max(rmaxF + 3, c.cubo ? rh + 1.5 : 0), ro = rf - max(2.5, 2 * m), NR = c.nr;
  const wr = min(max(3, (ro - ri) * 0.25), (0.6 * 2 * PI * ri) / NR), hw = max(1, ceil(wr / 2 / ri / DT));
  const temRaios = c.raios && ro - ri >= 5 && floor(N / NR) - 2 * hw >= 2, zt = c.cubo ? h + c.cuboH : h;
  const O = fatias(O0, 0, h, c.tipo, c.beta, rp, mao, c.legado), OT = O[O.length - 1].saida || O[O.length - 1];
  const F = new Float64Array(N); if (!semFuro) for (let k = 0; k < N; k++) F[k] = raioFuro(k * DT, tipoFuro, fd);
  const B0 = semFuro ? [[0, 0, 0]] : anelPolar(F, 0), BT = semFuro ? [[0, 0, zt]] : anelPolar(F, zt);
  const topo = c.cubo ? [circ(rh, h, N), circ(rh, zt, N)] : [];
  if (!temRaios) return volta([...O, ...topo, BT, B0]);
  // com raios: a coroa e o miolo são tubos ligados só nos segmentos dos raios
  const out = [], i0 = circ(ri, 0, N), iH = circ(ri, h, N), o0 = circ(ro, 0, N), oH = circ(ro, h, N);
  for (let s = 0; s + 1 < O.length; s++) costura(out, O[s], O[s + 1]);
  costura(out, OT, oH); costura(out, o0, O[0]);
  const dentro = [iH, ...topo, BT, B0, i0];
  for (let s = 0; s + 1 < dentro.length; s++) costura(out, dentro[s], dentro[s + 1]);
  const quad = (a, b, d, e) => { tri(out, a, b, d); tri(out, a, d, e); }, I = (k) => mod(k, N);
  for (let i = 0; i < NR; i++) {
    const cc = round((i * N) / NR), prox = i === NR - 1 ? N : round(((i + 1) * N) / NR);
    for (let k = cc - hw; k < cc + hw; k++) { quad(oH[I(k)], oH[I(k + 1)], iH[I(k + 1)], iH[I(k)]); quad(i0[I(k)], i0[I(k + 1)], o0[I(k + 1)], o0[I(k)]); }
    for (let k = cc + hw; k < prox - hw; k++) { quad(i0[I(k)], i0[I(k + 1)], iH[I(k + 1)], iH[I(k)]); quad(oH[I(k)], oH[I(k + 1)], o0[I(k + 1)], o0[I(k)]); }
    const e = I(cc + hw), f = I(prox - hw);
    quad(i0[e], iH[e], oH[e], o0[e]); quad(i0[f], o0[f], oH[f], iH[f]);
  }
  return out;
}

// ── montagem ──
/** Matriz 4×4 (por colunas): eixos locais lx, ly, lz e origem p, com a peça rodada `a` à volta do seu z e deslocada dz. */
function mat(p, a = 0, lx = [1, 0, 0], ly = [0, 1, 0], lz = [0, 0, 1], dz = 0) {
  const c = cos(a), s = sin(a), v = (i) => lx[i] * c + ly[i] * s, w = (i) => ly[i] * c - lx[i] * s;
  return [v(0), v(1), v(2), 0, w(0), w(1), w(2), 0, lz[0], lz[1], lz[2], 0, p[0] + lz[0] * dz, p[1] + lz[1] * dz, p[2] + lz[2] * dz, 1];
}
const peca = (id, nome, t, extra = {}) => ({ id, nome, ficheiro: `${id}.stl`, qtd: 1, tri: t, ...extra });

// ── modelos cilíndricos: reta, helicoidal, espinha, motriz, transparente ──
function cilindricas(c) {
  c.m = c.porDe ? c.De / (c.z1 + 2) : c.modulo;
  const { m, z1, z2 } = c, dist = (m * (z1 + z2)) / 2, apara = c.par && !c.legado;
  const ra1 = apara ? ponta(z1, z2, m, c.alfa) : (m * z1) / 2 + m, ra2 = apara ? ponta(z2, z1, m, c.alfa) : (m * z2) / 2 + m;
  const pecas = [peca('roda_1', 'Roda 1', malhaRoda(c, z1, c.ft1, c.fd1, 1, ra1))];
  if (c.par) pecas.push(peca('roda_2', 'Roda 2', malhaRoda(c, z2, c.ft2, c.fd2, -1, ra2)));
  return {
    pecas, anima: c.par, raio: c.par ? dist / 2 + ra2 + ra1 / 2 : ra1, centro: [c.par ? dist / 2 : 0, 0],
    montagem: (t) => [{ peca: 0, M: mat([0, 0, 0], t) }, ...(c.par ? [{ peca: 1, M: mat([dist, 0, 0], PI + PI / z2 - (t * z1) / z2) }] : [])],
    medidas: [`Módulo ${fmt(m)}`, `Ø primitivo ${fmt(m * z1)} mm`, `Ø exterior ${fmt(2 * ra1)} mm`,
      ...(c.par ? [`roda 2: Ø prim. ${fmt(m * z2)} / Ø ext. ${fmt(2 * ra2)} mm`, `entre eixos ${fmt(dist)} mm`] : [])],
  };
}

const ROLAMENTOS = { 608: [8, 22, 7], 623: [3, 10, 4], 624: [4, 13, 5], 625: [5, 16, 5], 626: [6, 19, 6], 6000: [10, 26, 8] };
function intermedia(c, avisos) {
  const r = ROLAMENTOS[c.rol.split(' ')[0]], D = r ? r[1] + c.ff : c.fd1 + c.ff + 0.2;
  c.m = c.porDe ? c.De / (c.z1 + 2) : c.modulo;
  const zMin = ceil((D + 4) / c.m + 2.5);
  if (c.z1 < zMin) { c.z1 = min(200, zMin); if (c.porDe) c.m = max(c.m, (D + 4) / (c.z1 - 2.5)); avisos.push(`Para caber o ${r ? 'rolamento' : 'veio'}, a roda fica com ${c.z1} dentes.`); }
  const h = r ? max(c.h, r[2] + 1.2) : c.h, rp = (c.m * c.z1) / 2, ra = rp + c.m;
  if (h > c.h) avisos.push(`A espessura passa a ${fmt(h)} mm para o rolamento ficar todo dentro.`);
  const O = fatias(contorno(c.z1, c.m, c.alfa, c.bl, ra, rp - 1.25 * c.m), 0, h, c.tipo, c.beta, rp, 1);
  // caixa do rolamento aberta em cima; em baixo um rebordo segura o anel de fora
  const furo = r ? [circ(D / 2, h), circ(D / 2, h - r[2]), circ(D / 2 - max(1, (r[1] - r[0]) * 0.12), h - r[2]), circ(D / 2 - max(1, (r[1] - r[0]) * 0.12), 0)] : [circ(D / 2, h), circ(D / 2, 0)];
  return {
    pecas: [peca('roda_intermedia', 'Roda intermédia', volta([...O, ...furo]))], anima: false, raio: ra, centro: [0, 0], montagem: (t) => [{ peca: 0, M: mat([0, 0, 0], t) }],
    medidas: [`Módulo ${fmt(c.m)}`, `Ø exterior ${fmt(2 * ra)} mm`, r ? `caixa do rolamento Ø ${fmt(D)} × ${r[2]} mm` : `furo liso Ø ${fmt(D)} mm (roda solta no veio)`],
  };
}

function composta(c, avisos) {
  c.m = c.porDe ? c.De / (c.z1 + 2) : c.modulo;
  const m2 = min(c.modulo2, (c.m * (c.z1 - 2.5) - 0.6) / 10), rfA = (c.m * (c.z1 - 2.5)) / 2;
  const zB = min(c.z2, floor((2 * rfA - 0.5) / m2 - 2));
  if (m2 < c.modulo2) avisos.push(`O módulo da roda de cima baixou para ${fmt(m2)} para caber na de baixo.`);
  if (zB < c.z2) avisos.push(`A roda de cima só pode ter ${zB} dentes para caber na de baixo.`);
  const roda = (z, m, z0, h, mao) => fatias(contorno(z, m, c.alfa, c.bl, (m * z) / 2 + m, (m * (z - 2.5)) / 2), z0, h, c.tipo, c.beta, (m * z) / 2, mao);
  // entre as duas, um círculo com os pontos de cada uma (as rodas têm números de pontos diferentes)
  const A = roda(c.z1, c.m, 0, c.h, 1), B = roda(zB, m2, c.h, c.h2, 1), raB = (m2 * (zB + 2)) / 2, vao = rfA - raB;
  const H = c.h + c.h2, furo = miolo(c, c.ft1, c.fd1, livre((m2 * (zB - 2.5)) / 2, 1.2), H, 0, false), ra = (c.m * c.z1) / 2 + c.m;
  return {
    pecas: [peca('roda_composta', 'Roda composta', volta([...A, circ(rfA - 0.3 * vao, c.h, A[0].length), circ(raB + 0.3 * vao, c.h, B[0].length), ...B, ...furo]))],
    anima: false, raio: max(ra, H), centro: [0, 0], montagem: (t) => [{ peca: 0, M: mat([0, 0, 0], t) }],
    medidas: [`Roda grande: módulo ${fmt(c.m)}, ${c.z1} dentes, Ø ext. ${fmt(2 * ra)} mm`, `pequena: módulo ${fmt(m2)}, ${zB} dentes, Ø ext. ${fmt(m2 * (zB + 2))} mm`],
  };
}

// ── cremalheira ──
function cremalheira(c) {
  c.m = c.porDe ? c.De / (c.z1 + 2) : c.modulo;
  const { m, z1, h } = c, rp = (m * z1) / 2, ta = tan(c.alfa * GR), p = PI * m, n = c.nCrem, L = n * p;
  const ha = min(m, rp * sin(c.alfa * GR) ** 2), hf = 1.25 * m, w = p / 4 - c.bl / 2;   // meia-espessura do dente na linha primitiva
  const y0 = c.crBase, topo = [];
  for (let i = 0; i < n; i++) { const x = (i + 0.5) * p; topo.push([x - w - hf * ta, y0], [x - w + ha * ta, y0 + hf + ha], [x + w - ha * ta, y0 + hf + ha], [x + w + hf * ta, y0]); }
  topo.unshift([0, y0]); topo.push([L, y0]);
  const out = [], q = (a, b, d, e) => { tri(out, a, b, d); tri(out, a, d, e); }, P = ([x, y], z) => [x - L / 2, y, z];
  for (let i = 0; i + 1 < topo.length; i++) {
    const a = topo[i], b = topo[i + 1], a0 = [a[0], 0], b0 = [b[0], 0];
    q(P(a0, h), P(b0, h), P(b, h), P(a, h)); q(P(b0, 0), P(a0, 0), P(a, 0), P(b, 0));      // topo e fundo
    q(P(a, 0), P(a, h), P(b, h), P(b, 0)); q(P(a0, 0), P(b0, 0), P(b0, h), P(a0, h));      // dentes e costas
  }
  const e = topo[0], f = topo[topo.length - 1];
  q(P([e[0], 0], 0), P([e[0], 0], h), P(e, h), P(e, 0)); q(P([f[0], 0], 0), P(f, 0), P(f, h), P([f[0], 0], h));
  const yp = y0 + hf + rp, fase = n % 2 ? 0 : PI / z1, curso = max(0, L / 2 - p);
  return {
    pecas: [peca('cremalheira', 'Cremalheira', out), peca('pinhao', 'Pinhão', malhaRoda(c, z1, c.ft1, c.fd1, 1))],
    anima: true, raio: max(L / 2, (yp + rp + m) / 2), centro: [0, (yp + rp + m) / 2],
    // o pinhão roda no sítio e a cremalheira vai e vem (com dente ou intervalo ao centro conforme n)
    montagem: (t) => { const x = curso * sin((t * rp) / (curso || 1)); return [{ peca: 0, M: mat([x, 0, 0]) }, { peca: 1, M: mat([0, yp, 0], -PI / 2 + PI / z1 + fase + x / rp) }]; },
    medidas: [`Módulo ${fmt(m)}`, `cremalheira ${fmt(L)} × ${fmt(y0 + hf + ha)} × ${fmt(h)} mm`, `avanço por volta ${fmt(2 * PI * rp)} mm`, `eixo do pinhão a ${fmt(yp)} mm das costas da cremalheira`],
  };
}

// ── interna e planetária ──
/** Anel com dentes por dentro (intervalo 0 centrado em +x), talhado para um pinhão de zp dentes. */
function anelInterno(c, zr, zp) {
  const { m } = c, rp = (m * zr) / 2, rb = rp * cos(c.alfa * GR), dist = (m * (zr - zp)) / 2;
  const rTopo = max(rp - m, hypot(rb, dist * sin(c.alfa * GR))), rFundo = rp + 1.25 * m, rExt = rFundo + c.parede;
  const D = contorno(zr, m, c.alfa, -c.bl, rFundo, rTopo);
  return { tri: volta([circ(rExt, 0, 240), circ(rExt, c.h, 240), anelPolar(D, c.h), anelPolar(D, 0)]), rExt, rTopo, dist };
}
const moduloAnel = (c, zr) => (c.porDe ? max(0.3, (c.De - 2 * c.parede) / (zr + 2.5)) : c.modulo);

function interna(c, avisos) {
  const zp = c.z2, zr = max(c.z1, zp + 10);
  if (zr > c.z1) avisos.push(`O anel precisa de pelo menos mais 10 dentes do que o pinhão: fica com ${zr}.`);
  c.m = moduloAnel(c, zr);
  const a = anelInterno(c, zr, zp), pinhao = c.par ? malhaRoda({ ...c, cubo: false }, zp, c.ft2, c.fd2, 1) : null;
  return {
    pecas: [peca('anel_interno', 'Anel com dentes por dentro', a.tri), ...(pinhao ? [peca('pinhao', 'Pinhão', pinhao)] : [])],
    anima: c.par, raio: a.rExt, centro: [0, 0],
    montagem: (t) => [{ peca: 0, M: mat([0, 0, 0], t) }, ...(c.par ? [{ peca: 1, M: mat([a.dist, 0, 0], (t * zr) / zp) }] : [])],
    medidas: [`Módulo ${fmt(c.m)}`, `anel: Ø ext. ${fmt(2 * a.rExt)} mm, Ø entre pontas ${fmt(2 * a.rTopo)} mm`, `entre eixos com o pinhão de ${zp} dentes ${fmt(a.dist)} mm`],
  };
}

function planetaria(c, avisos) {
  let zs = max(10, c.z1), zp = max(10, c.z2), n = c.nPlan;
  // os planetas só entram igualmente espaçados se (sol + anel) for múltiplo do n.º de planetas, e só cabem lado a lado até certo número
  const cabe = (k) => (zs + zp) * sin(PI / k) > zp + 2.3;
  while (n > 2 && !cabe(n)) n--;
  if (n < c.nPlan) avisos.push(`Só cabem ${n} planetas.`);
  const pedido = zs; while ((2 * (zs + zp)) % n) zs++;
  if (zs !== c.z1) avisos.push(`O sol fica com ${zs} dentes${zs !== pedido ? ` para os ${n} planetas ficarem igualmente espaçados` : ' (mínimo)'}.`);
  if (zp !== c.z2) avisos.push(`Os planetas ficam com ${zp} dentes (mínimo).`);
  const zr = zs + 2 * zp; c.m = max(0.8, moduloAnel(c, zr));
  if (c.m > moduloAnel(c, zr)) avisos.push('O módulo fica em 0,8 (mínimo para os planetas terem furo).');
  const { m, h } = c, a = (m * (zs + zp)) / 2, an = anelInterno(c, zr, zp), cs = { ...c, cubo: false, raios: false };
  const rfP = (m * (zp - 2.5)) / 2, dPino = min(c.fd2, 2 * (rfP - 2.2)), folgaP = c.ff + 0.1;
  const pecas = [
    peca('anel', 'Anel (fixo)', an.tri),
    peca('sol', 'Sol', malhaRoda(cs, zs, c.ft1, c.fd1, 1, ponta(zs, zp, m, c.alfa))),
    peca('planeta', 'Planeta', malhaRoda({ ...cs, ff: folgaP }, zp, 'Redondo', dPino, 1, ponta(zp, zs, m, c.alfa)), { qtd: n }),
  ];
  const eB = 3, rPino = dPino / 2, rCentro = min((c.fd1 + 1) / 2, a - rPino - 2), rDisco = min(a + rPino + 3, an.rExt);
  if (c.porta) {
    // disco com pinos numa só malha: o topo do disco é furado na base de cada pino
    const circulo = (x, y, r, k = 64) => Array.from({ length: k }, (_, i) => [x + r * cos((2 * PI * i) / k), y + r * sin((2 * PI * i) / k)]);
    const fora = circulo(0, 0, rDisco, 180), centro = circulo(0, 0, rCentro), pinos = Array.from({ length: n }, (_, i) => circulo(a * cos((2 * PI * i) / n), a * sin((2 * PI * i) / n), rPino));
    const out = [], em = (l, z) => l.map(([x, y]) => [x, y, z]);
    const plano = (contornos, z, cima) => {
      const pts = contornos.flat(), furos = []; let k = 0; for (const q of contornos.slice(0, -1)) furos.push(k += q.length);
      const ix = earcut(pts.flat(), furos);
      for (let i = 0; i < ix.length; i += 3) {
        const [A, B, C] = [pts[ix[i]], pts[ix[i + 1]], pts[ix[i + 2]]], s = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
        const [P, Q, R] = [A, B, C].map(([x, y]) => [x, y, z]); if ((s > 0) === cima) tri(out, P, Q, R); else tri(out, P, R, Q);
      }
    };
    costura(out, em(fora, 0), em(fora, eB)); costura(out, em(centro, eB), em(centro, 0));
    plano([fora, centro], 0, false); plano([fora, centro, ...pinos], eB, true);
    for (const q of pinos) { costura(out, em(q, eB), em(q, eB + h + 0.4)); plano([q], eB + h + 0.4, true); }
    pecas.push(peca('porta_planetas', 'Porta-planetas', out));
  }
  const wc = zs / (zs + zr), fAnel = (PI * (zp + 1)) / zr;
  return {
    pecas, anima: true, raio: an.rExt, centro: [0, 0],
    montagem: (t) => [
      { peca: 0, M: mat([0, 0, 0], fAnel) }, { peca: 1, M: mat([0, 0, 0], t) },
      ...Array.from({ length: n }, (_, i) => { const f = (2 * PI * i) / n + wc * t; return { peca: 2, M: mat([a * cos(f), a * sin(f), 0], PI + PI / zp - ((t - f) * zs) / zp + f) }; }),
      ...(c.porta ? [{ peca: 3, M: mat([0, 0, -eB - 0.2], wc * t) }] : []),
    ],
    medidas: [`Módulo ${fmt(m)}`, `sol ${zs}, planetas ${n} × ${zp}, anel ${zr} dentes`, `Ø exterior ${fmt(2 * an.rExt)} mm`, `redução 1 : ${fmt(1 + zr / zs)} (entra no sol, sai no porta-planetas)`],
  };
}

// ── cónicas (evolvente esférica, eixos a 90°) ──
function conicas(c, avisos) {
  const espiral = c.modelo === 'conicaEspiral', zMin = !espiral ? 10 : c.alfa < 20 ? 16 : 12, z1 = max(zMin, c.z1), z2 = max(zMin, c.z2);
  if (z1 !== c.z1 || z2 !== c.z2) avisos.push(`As cónicas ${espiral ? 'espirais ' : ''}têm no mínimo ${zMin} dentes.`);
  const g1 = atan2(z1, z2), g = [g1, PI / 2 - g1], Z = [z1, z2];
  const m = c.m = c.porDe ? c.De / (z1 + 2 * cos(g1)) : c.modulo, Re = (m * z1) / (2 * sin(g1));
  const largura = min(c.h, Re / 3), Ri = Re - largura;
  if (largura < c.h - 0.01) avisos.push(`A largura do dente fica em ${fmt(largura)} mm (um terço do cone).`);
  const gb = g.map((x) => Math.asin(sin(x) * cos(c.alfa * GR))), arco = g.map((x, i) => acos(cos(x) / cos(gb[i])));
  const base = c.cubo ? c.cuboH : max(2, 1.2 * m);
  const roda = (i, mao, tf, df) => {
    const z = Z[i], gp = g[i], b = gb[i], ga = min(gp + atan(m / Re), acos(cos(b) * cos(arco[0] + arco[1]))), gf = gp - atan((1.25 * m) / Re), gc = gf - 0.004 - (0.1 * m) / Re;
    const inve = (x) => acos(min(1, cos(x) / cos(b))) / sin(b) - acos(min(1, tan(b) / tan(x)));
    const meia = (PI / 2 - c.bl / m) / z + inve(gp), f = (x) => meia - inve(x), r0 = max(b, gf), pa = max(0, f(ga)), pr = f(r0);
    const K = pontosDente(z), N = z * K, G = new Float64Array(N);
    for (let k = 0; k < N; k++) { const j = k % K, dl = (min(j, K - j) * 2 * PI) / N; G[k] = dl <= pa ? ga : dl >= pr ? gf : inverter(f, dl, r0, ga); }
    const Z0 = base + Re * cos(gc), S = espiral ? lim(ceil(Math.log(Re / Ri) * tan(c.beta * GR) / sin(gp) / GR), 8, 48) : 1, a = [];   // uma fatia por grau de torção
    const rc = Re * sin(gc), ri = Ri * sin(gc), zt = Z0 - Ri * cos(gc);
    a.push(circ(rc, 0, N), circ(rc, base, N));
    // anel de dentes na esfera de raio R; q < 1 aproxima-o do círculo de dentro (as faces são esféricas: um anel a meio evita triângulos cruzados)
    const anelR = (R, q = 1) => {
      const d = espiral ? (mao * Math.log(R / Re) * tan(c.beta * GR)) / sin(gp) : 0, l = [];
      for (let k = 0; k < N; k++) { const t = (2 * PI * k) / N + d, x = gc + (G[k] - gc) * q; l.push([R * sin(x) * cos(t), R * sin(x) * sin(t), Z0 - R * cos(x)]); }
      return l;
    };
    a.push(anelR(Re, 0.5));
    for (let s = 0; s <= S; s++) a.push(anelR(Re - (largura * s) / S));
    a.push(anelR(Ri, 0.5));
    // com a espiral, os dentes acabam rodados: o círculo de dentro acompanha-os e segue para o furo a partir do ponto mais perto do ângulo 0
    const dF = espiral ? (mao * Math.log(Ri / Re) * tan(c.beta * GR)) / sin(gp) : 0, nC = N, j = round(dF / ((2 * PI) / nC));
    const den = Array.from({ length: nC }, (_, k) => { const t = (2 * PI * k) / nC + dF; return [ri * cos(t), ri * sin(t), zt]; });
    den.saida = Array.from({ length: nC }, (_, k) => den[mod(k - j, nC)]);
    a.push(den, ...miolo(c, tf, df, livre(ri, 1.2), zt, 0, false));
    return { tri: volta(a), Z0, ra: Re * sin(ga) };
  };
  const A = roda(0, 1, c.ft1, c.fd1), pecas = [peca('roda_1', 'Roda 1', A.tri)], B = c.par ? roda(1, -1, c.ft2, c.fd2) : null;
  if (B) pecas.push(peca('roda_2', 'Roda 2', B.tri));
  return {
    pecas, anima: c.par, raio: c.par ? max(A.ra, B.ra, Re) * 1.05 : max(A.ra, A.Z0 / 1.5), centro: [c.par ? Re * 0.35 : 0, 0],
    montagem: (t) => [{ peca: 0, M: mat([0, 0, 0], t) }, ...(B ? [{ peca: 1, M: mat([B.Z0, 0, A.Z0], PI / z2 - (t * z1) / z2, [0, 0, -1], [0, -1, 0], [-1, 0, 0]) }] : [])],
    medidas: [`Módulo ${fmt(m)}`, `Ø exterior ${fmt(2 * A.ra)} mm`, `para engrenar a 90° com ${z2} dentes`, `da base da roda 1 ao eixo da roda 2: ${fmt(A.Z0)} mm`, ...(B ? [`da base da roda 2 ao eixo da roda 1: ${fmt(B.Z0)} mm`] : [])],
  };
}

// ── coroa (dentes de frente), talhada pelo pinhão ──
function coroa(c, avisos) {
  const z1 = max(16, c.z1), z2 = max(10, min(c.z2, floor(z1 * 0.75)));
  if (z1 !== c.z1) avisos.push(`A coroa tem no mínimo 16 dentes.`);
  if (z2 !== c.z2) avisos.push(`O pinhão fica com ${z2} dentes para engrenar bem com a coroa.`);
  const kI = 0.95;
  let m = c.porDe ? max(0.3, (c.De / 2 - c.h) / ((kI * z1) / 2)) : c.modulo;
  let b = min(c.h, 0.13 * m * z1);
  if (c.porDe && b < c.h) { m = c.De / 2 / ((kI * z1) / 2 + 0.13 * z1); b = 0.13 * m * z1; }
  c.m = m;
  if (b < c.h - 0.01) avisos.push(`A largura dos dentes fica em ${fmt(b)} mm (mais para fora acabam em bico).`);
  const rIn = (kI * m * z1) / 2, rOut = rIn + b, rp2 = (m * z2) / 2, ra2 = rp2 + m, chao = max(2.5, 1.5 * m) + (c.cubo ? c.cuboH : 0), zp = chao + 1.25 * m;
  // pinhão talhador: mais comprido 0,25 m na ponta (folga) e mais grosso (folga entre dentes)
  const T = contorno(z2, m, c.alfa, -c.bl, ra2 + 0.25 * m, rp2 - 1.05 * m), NT = T.length, NF = 96, NY = 400, yM = ra2 + 0.25 * m, E = [];
  for (let f = 0; f < NF; f++) {       // E[f][y] = até onde o talhador desce em cada posição lateral
    const e = new Float64Array(NY + 1).fill(-1e9), fi = (2 * PI * f) / NF / z2;
    let ya = 0, da = 0;
    for (let k = -floor(NT / 4); k <= NT / 4; k++) {
      const r = T[mod(k, NT)], t = (2 * PI * k) / NT + fi, y = ((r * sin(t)) / yM + 1) * NY / 2, d = r * cos(t);
      if (k > -floor(NT / 4)) for (let q = ceil(min(y, ya)); q <= max(y, ya); q++) if (q >= 0 && q <= NY) e[q] = max(e[q], abs(y - ya) < 1e-9 ? max(d, da) : da + ((d - da) * (q - ya)) / (y - ya));
      ya = y; da = d;
    }
    E.push(e);
  }
  const K = 64, N = z1 * K, S = max(6, ceil(b / 0.6)), topo = zp + min(m, rp2 * sin(c.alfa * GR) ** 2), dentes = [];
  for (let s = 0; s <= S; s++) {
    const r = rOut - (b * s) / S, H = new Float64Array(K), J = ceil(Math.asin(min(1, yM / r)) / ((2 * PI) / z1 / NF)) + NF;
    for (let k = 0; k < K; k++) {
      const th = (2 * PI * k) / N; let z = topo;
      for (let j = -J; j <= J; j++) {
        const y = ((r * sin(th + (2 * PI * j) / z1 / NF)) / yM + 1) * NY / 2; if (y < 0 || y >= NY) continue;
        const e = E[mod(j, NF)], i = floor(y), d = e[i] + (e[i + 1] - e[i]) * (y - i);
        if (zp + rp2 - d < z) z = zp + rp2 - d;
      }
      H[k] = z;
    }
    const anel = []; for (let k = 0; k < N; k++) { const t = (2 * PI * k) / N; anel.push([r * cos(t), r * sin(t), H[k % K]]); }
    dentes.push(anel);
  }
  const zc = chao - 0.05, rb = rIn - 0.3 * m;
  const cor = volta([circ(rOut, 0, 240), ...dentes, circ(rb, zc, N), ...miolo(c, c.ft1, c.fd1, livre(rb, 2), zc, 0, false)]);
  const pecas = [peca('coroa', 'Coroa', cor)], hp = b + 2, xp = (rIn + rOut) / 2 - hp / 2;
  if (c.par) pecas.push(peca('pinhao', 'Pinhão', malhaRoda({ ...c, h: hp, cubo: false, raios: false, tipo: 'Reto' }, z2, c.ft2, c.fd2, 1)));
  return {
    pecas, anima: c.par, raio: rOut * 1.05, centro: [0, 0],
    montagem: (t) => [{ peca: 0, M: mat([0, 0, 0], t) }, ...(c.par ? [{ peca: 1, M: mat([xp, 0, zp + rp2], (t * z1) / z2, [0, 0, -1], [0, 1, 0], [1, 0, 0]) }] : [])],
    medidas: [`Módulo ${fmt(m)}`, `Ø exterior ${fmt(2 * rOut)} mm`, `eixo do pinhão (${z2} dentes) a ${fmt(zp + rp2)} mm da base da coroa`],
  };
}

// ── sem-fim e roda (a roda é talhada pelo próprio sem-fim) ──
function semFim(c, avisos) {
  const z2 = max(18, c.z1), n = c.entradas, m = c.m = c.porDe ? c.De / (z2 + 2) : c.modulo;
  if (z2 !== c.z1) avisos.push('A roda do sem-fim tem no mínimo 18 dentes.');
  const dMin = max(6 * m, 2 * n * m, c.ft2 === 'Sem furo' ? 0 : min(c.fd2, 60) + 2.5 * m + 4), d1 = max(c.sfD, dMin), r1 = d1 / 2, r2 = (m * z2) / 2, C = r1 + r2;
  if (d1 > c.sfD + 0.01) avisos.push(`O sem-fim fica com Ø primitivo ${fmt(d1)} mm para não ficar fraco.`);
  const p = PI * m, passo = n * p, ta = tan(c.alfa * GR), h = min(c.h, 0.75 * d1);
  if (h < c.h) avisos.push(`A roda fica com ${fmt(h)} mm de espessura (a largura do sem-fim).`);
  // raio do fio a uma distância axial u do seu eixo
  const fio = (u, w, ra, rf) => { const r = r1 + (w - u) / ta; return r > ra ? ra : r < rf ? rf : r; };
  const wS = p / 4 - c.bl / 2, wT = p / 4 + c.bl / 2;
  // sem-fim
  const NA = 96, NL = min(900, ceil(c.sfL / (p / 40))), aneis = [];
  for (let s = 0; s <= NL; s++) {
    const y = (c.sfL * s) / NL - c.sfL / 2, R = new Float64Array(NA);
    for (let k = 0; k < NA; k++) { const u = mod(y - (passo * k) / NA + p / 2, p) - p / 2; R[k] = fio(abs(u), wS, r1 + m, r1 - 1.25 * m); }
    aneis.push(anelPolar(R, (c.sfL * s) / NL));
  }
  const sf = volta([...aneis, ...miolo(c, c.ft2, c.fd2, livre(r1 - 1.25 * m, 1.5), c.sfL, 0, false)]);
  // roda: em cada fatia e direção, o primeiro ponto que o talhador alcança em toda a rotação
  const K = 64, N = z2 * K, S = max(6, ceil(h / 0.8)), NF = 64, rT = r1 + 1.25 * m, rI = r2 - 1.4 * m, rO = r2 + m, roda = [];
  const J = ceil((acos(min(1, (C - rT) / rO)) * z2 * NF) / (2 * PI)) + 1, M = 20;
  for (let s = 0; s <= S; s++) {
    const z = (h * s) / S - h / 2, R = new Float64Array(K).fill(rO);
    for (let j = -J - K; j <= J; j++) {
      const desl = (p * j) / NF;       // avanço do fio nesta posição
      for (let k = 0; k < K; k++) {
        const fi = (2 * PI * (k / K + j / NF)) / z2, cf = cos(fi), sf2 = sin(fi);
        const dentro = (r) => { const x = C - r * cf, q = hypot(x, z); if (q >= rT) return false; if (q <= r1 - m) return true; const u = mod(r * sf2 - desl - (passo * atan2(z, x)) / (2 * PI) + p / 2, p) - p / 2; return q < fio(abs(u), wT, rT, r1 - m); };
        if (C - R[k] * cf >= rT) continue;
        let a = rI, b = -1;
        for (let i = 1; i <= M; i++) { const r = rI + ((R[k] - rI) * i) / M; if (dentro(r)) { b = r; break; } a = r; }
        if (b < 0) continue;
        for (let i = 0; i < 10; i++) { const q = (a + b) / 2; if (dentro(q)) b = q; else a = q; }
        R[k] = a;
      }
    }
    const Q = new Float64Array(N); for (let k = 0; k < N; k++) Q[k] = R[k % K];
    roda.push(anelPolar(Q, z + h / 2));
  }
  const rd = volta([...roda, ...miolo(c, c.ft1, c.fd1, livre(r2 - 1.4 * m, 2), h, livre(r2 - 1.4 * m, 0.5), c.cubo)]);
  return {
    pecas: [peca('roda', 'Roda', rd), peca('sem_fim', 'Sem-fim', sf)], anima: true, raio: max(C / 2 + r1 + m, r2 + m, c.sfL / 2), centro: [r1 + m, 0],
    montagem: (t) => [{ peca: 0, M: mat([0, 0, 0], t) }, { peca: 1, M: mat([C, -c.sfL / 2, h / 2], (-t * z2) / n, [-1, 0, 0], [0, 0, 1], [0, 1, 0]) }],
    medidas: [`Módulo ${fmt(m)}`, `redução ${fmt(z2 / n)} : 1`, `roda Ø exterior ${fmt(2 * rO)} mm`, `sem-fim Ø exterior ${fmt(d1 + 2 * m)} mm`, `entre eixos ${fmt(C)} mm`],
  };
}

// ── polia e correia dentada ──
// passo, distância da linha primitiva à face da polia, profundidade e largura do dente na polia, espessura das costas da correia
const PERFIS = {
  GT2: { p: 2, u: 0.254, d: 0.764, w: 1.494, c: 0.63 }, GT3: { p: 3, u: 0.381, d: 1.169, w: 2.31, c: 1.26 },
  HTD3: { p: 3, u: 0.381, d: 1.289, w: 2.27, c: 1.19 }, HTD5: { p: 5, u: 0.5715, d: 2.199, w: 3.781, c: 1.74 }, T5: { p: 5, u: 0.5, d: 1.3, w: 3.264, c: 1, trap: 2.05 },
};
function correia(c, avisos) {
  const chave = c.perfil.startsWith('GT2') ? 'GT2' : c.perfil.startsWith('GT3') ? 'GT3' : c.perfil.startsWith('HTD 3M') ? 'HTD3' : c.perfil.startsWith('HTD 5M') ? 'HTD5' : 'T5';
  const q = PERFIS[chave], zMin = { GT2: 14, GT3: 14, HTD3: 14, HTD5: 14, T5: 12 }[chave], duas = c.conj !== 'Só a polia', comCorreia = c.conj === 'Duas polias e correia';
  const z1 = max(zMin, c.z1), z2 = max(zMin, c.z2);
  if (z1 !== c.z1 || (duas && z2 !== c.z2)) avisos.push(`Uma polia ${chave} tem no mínimo ${zMin} dentes.`);
  const Rp = (z) => (z * q.p) / (2 * PI), aba = q.c + 0.6, e0 = 1, rampa = 0.4, H0 = c.larg + 0.6;
  // profundidade abaixo da face, a uma distância lateral y do eixo do intervalo
  const fundo = (y, w, d, trap) => (y >= w / 2 ? 0 : trap ? min(d, ((w / 2 - y) / ((w - trap) / 2)) * d) : max(0, d - w / 2) + sqrt(max(0, (w * w) / 4 - y * y)));
  const polia = (z, tf, df) => {
    const Ro = Rp(z) - q.u, K = 64, N = z * K, R = new Float64Array(N);
    for (let k = 0; k < N; k++) { const j = k % K, t = (min(j, K - j) * 2 * PI) / N; let r = Ro; for (let i = 0; i < 12; i++) r = (r + (Ro - fundo(r * sin(t), q.w, q.d, q.trap)) / cos(t)) / 2; R[k] = min(Ro, r); }
    const baixo = c.abas !== 'Sem abas', cima = c.abas === 'Dos dois lados', rA = Ro + aba, a = [];
    let zt = 0; if (baixo) { a.push(circ(rA, 0), circ(rA, e0)); zt = e0 + rampa; }
    a.push(anelPolar(R, zt), anelPolar(R, zt + H0)); zt += H0;
    if (cima) { const s = aba + q.d; a.push(circ(rA, zt + s), circ(rA, zt + s + 0.6)); zt += s + 0.6; }   // 45°: imprime sem suportes
    return { tri: volta([...a, ...miolo(c, tf, df, livre(Ro - q.d, 0.8), zt, Ro - q.d - 0.2, c.cubo)]), rA: baixo ? rA : Ro, Ro };
  };
  const A = polia(z1, c.ft1, c.fd1), B = duas ? polia(z2, c.ft2, c.fd2) : null, R1 = Rp(z1), R2 = Rp(z2);
  const pecas = [peca('polia_1', 'Polia 1', A.tri)]; if (B) pecas.push(peca('polia_2', 'Polia 2', B.tri));
  let zc = c.zc, C = 0, ft = PI / 2;
  if (B) {
    const compr = (d) => { const f = acos((R1 - R2) / d); return 2 * d * sin(f) + 2 * (PI - f) * R1 + 2 * f * R2; }, dMin = max(A.rA + B.rA + 1, abs(R1 - R2) + 1);
    const zMinC = ceil(compr(dMin) / q.p); if (zc < zMinC) { zc = zMinC; avisos.push(`A correia precisa de pelo menos ${zc} dentes para estas polias.`); }
    let lo = dMin, hi = zc * q.p; for (let i = 0; i < 60; i++) { const k = (lo + hi) / 2; if (compr(k) < zc * q.p) lo = k; else hi = k; }
    C = (lo + hi) / 2; ft = acos((R1 - R2) / C);
  }
  if (comCorreia) {
    const L = zc * q.p, L1 = R1 * (PI - ft), Lt = C * sin(ft), L2 = 2 * ft * R2;
    // ponto da linha primitiva (s a partir da esquerda da polia 1) deslocado `o` para fora
    const ponto = (s, o) => {
      s = mod(s, L); let ang, x0 = 0, R = R1, d = 0;
      if (s < L1) ang = PI + s / R1; else if (s < L1 + Lt) { ang = -ft; d = s - L1; } else if (s < L1 + Lt + L2) { ang = -ft + (s - L1 - Lt) / R2; x0 = C; R = R2; }
      else if (s < L1 + 2 * Lt + L2) { ang = ft; d = s - L1 - Lt - L2; x0 = C; R = R2; } else ang = ft + (s - L1 - 2 * Lt - L2) / R1;
      return [x0 + (R + o) * cos(ang) - d * sin(ang), (R + o) * sin(ang) + d * cos(ang)];
    };
    const fg = 0.06 + 0.02 * q.p, w = q.w - 2 * fg, d = q.d - fg, dentro = [[-q.p / 2, 0], [-(q.p / 2 + w / 2) / 2, 0]];   // dente da correia, mais pequeno do que o intervalo
    if (q.trap) { const b = q.trap - 2 * fg; dentro.push([-w / 2, 0], [-b / 2, d], [b / 2, d], [w / 2, 0]); }
    else for (let i = 0; i <= 14; i++) { const t = (PI * i) / 14; if (i === 0) dentro.push([-w / 2, 0]); dentro.push([(-w / 2) * cos(t), max(0.02, d - w / 2) + (w / 2) * sin(t)]); if (i === 14) dentro.push([w / 2, 0]); }
    dentro.push([(q.p / 2 + w / 2) / 2, 0]);
    const F = [], D = [], n = dentro.length;
    for (let i = 0; i < zc; i++) for (let k = 0; k < n; k++) { D.push(ponto(i * q.p + dentro[k][0], -q.u + 0.02 - dentro[k][1])); F.push(ponto((i + k / n - 0.5) * q.p, q.c - q.u)); }
    const em = (l, z) => l.map(([x, y]) => [x - C / 2, y, z]);
    pecas.push(peca('correia', 'Correia (TPU)', volta([em(F, 0), em(F, c.larg), em(D, c.larg), em(D, 0)]), { material: 'borracha' }));
  }
  const zB = c.abas === 'Sem abas' ? 0.3 : e0 + rampa + 0.3;
  return {
    pecas, anima: false, raio: B ? (C + A.rA + B.rA) / 2 : A.rA, centro: [C / 2, 0],
    montagem: () => [{ peca: 0, M: mat([0, 0, 0], PI) }, ...(B ? [{ peca: 1, M: mat([C, 0, 0], zc % 2 ? PI / z2 : 0) }] : []), ...(comCorreia ? [{ peca: 2, M: mat([C / 2, 0, zB]) }] : [])],
    medidas: [`Passo ${fmt(q.p)} mm`, `polia 1: Ø primitivo ${fmt(2 * R1)} / Ø dos dentes ${fmt(2 * A.Ro)} mm`, ...(B ? [`polia 2: Ø dos dentes ${fmt(2 * B.Ro)} mm`, `correia de ${zc} dentes (${fmt(zc * q.p)} mm)`, `entre eixos ${fmt(C)} mm`] : [])],
  };
}

const FABRICA = {
  reta: cilindricas, helicoidal: cilindricas, espinha: cilindricas, motriz: cilindricas, transparente: cilindricas, intermedia, composta, cremalheira, interna, planetaria,
  conica: conicas, conicaEspiral: conicas, coroa, semfim: semFim, correia,
};

export function gerarRodas(params) {
  const c = config(params || {}), avisos = []; c.avisos = avisos;
  const r = FABRICA[c.modelo](c, avisos);
  if (c.modelo === 'transparente') for (const q of r.pecas) q.material = 'transparente';
  return { modelo: c.modelo, ...r, avisos: [...new Set(avisos)] };
}

/** Todas as peças (com as repetidas) lado a lado na mesa, num só STL. */
export function rodasNaMesa(r) {
  const cx = r.pecas.flatMap((q) => {
    let a = Infinity, b = -Infinity, d = Infinity, e = -Infinity;
    for (let i = 0; i < q.tri.length; i += 3) { a = min(a, q.tri[i]); b = max(b, q.tri[i]); d = min(d, q.tri[i + 1]); e = max(e, q.tri[i + 1]); }
    return Array.from({ length: q.qtd }, () => ({ q, a, d, w: b - a, h: e - d }));
  }).sort((p, q) => q.h - p.h);
  const larg = max(...cx.map((x) => x.w), sqrt(cx.reduce((s, x) => s + (x.w + 4) * (x.h + 4), 0)) * 1.25), out = [];
  let x = 0, y = 0, linha = 0;
  for (const k of cx) {
    if (x > 0 && x + k.w > larg + 0.01) { x = 0; y += linha + 4; linha = 0; }
    for (let i = 0; i < k.q.tri.length; i += 3) out.push(k.q.tri[i] - k.a + x, k.q.tri[i + 1] - k.d + y, k.q.tri[i + 2]);
    x += k.w + 4; linha = max(linha, k.h);
  }
  return out;
}

const DICAS = {
  semfim: ['Imprime o sem-fim de pé, devagar, e põe massa lubrificante: há muito atrito.'], planetaria: ['Encaixa o porta-planetas por baixo: um planeta em cada pino e o sol ao centro.'],
  correia: ['Imprime as polias em PETG ou PLA e a correia em TPU (95A), deitada como está no ficheiro. Também servem correias compradas do mesmo passo.'],
  intermedia: ['O rolamento entra por cima, à pressão. Se ficar apertado, aumenta a folga do furo.'], transparente: ['Usa PETG ou PLA transparente, camada de 0,2 mm, extrusão devagar e enchimento de 100% para ficar mais límpida.'],
  conica: ['Os dois eixos ficam a 90°. Imprime com a base larga para baixo.'], conicaEspiral: ['Os dois eixos ficam a 90°. A roda 2 tem a espiral ao contrário: não troques por duas iguais.'],
  coroa: ['O eixo do pinhão fica deitado, a apontar para o centro da coroa.'],
};
/** LEIA-ME que acompanha os conjuntos com várias peças. */
export function guiaRodas(r) {
  return ['pp3d.pt — Rodas dentadas', `Modelo: ${MODELOS[r.modelo]}`, '', 'Peças:', ...r.pecas.map((q) => `  - ${q.ficheiro}: ${q.nome}${q.qtd > 1 ? ` (imprime ${q.qtd})` : ''}`),
    '', 'Medidas:', ...r.medidas.map((x) => `  - ${x}`), ...(r.avisos.length ? ['', 'Ajustes feitos:', ...r.avisos.map((x) => `  - ${x}`)] : []),
    '', 'Impressão:', ...(DICAS[r.modelo] || []).map((x) => `  - ${x}`), '  - Imprime as peças na posição em que vêm no ficheiro, sem suportes.', '  - Para esforço usa PETG ou nylon, com 4 paredes e 40% de enchimento.', ''].join('\r\n');
}
