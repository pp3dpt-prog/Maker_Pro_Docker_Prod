/**
 * Quadro com a tua Foto (generation_schema.engine/gerador = "quadro-foto") — partilhado TAL E QUAL
 * entre o backend (app/quadroFoto.js) e o site (lib/quadroFoto.js): o que se vê é o que se descarrega.
 *
 * A foto chega já em contornos a preto (app/retratoFoto.js). Dois fundos possíveis:
 *
 *  • Padrão ("infill"): a 1.ª parte da impressão leva a moldura, o padrão e a silhueta CHEIA do retrato
 *    na cor do fundo; a 2.ª leva a moldura e o retrato na outra cor. O retrato assenta sempre em
 *    material (não há pontes nem pedaços soltos) e só há UMA troca de cor.
 *  • Tule: sem padrão. Imprime-se metade da altura, pausa, estende-se o tule por cima e a outra
 *    metade prende-o. Os pedaços soltos do retrato ficam seguros pelo tule.
 */
import ClipperLib from 'clipper-lib';
import { textoParaPaths } from './termoformagem.js';

export const ENGINE_QUADRO = 'quadro-foto';
export const FUNDOS = ['Padrão', 'Tule'];
export const PADROES = ['Favos', 'Losangos', 'Grelha', 'Triângulos', 'Escamas', 'Voronoi', 'Estrelas', 'Ondas'];
export const FORMAS_QUADRO = ['Retângulo', 'Arco', 'Oval', 'Coração'];
export const CAMADA = 0.2;

const C = ClipperLib, ESC = 1000, PI = Math.PI, NZ = C.PolyFillType.pftNonZero, EO = C.PolyFillType.pftEvenOdd;
const P = (x, y) => ({ X: Math.round(x * ESC), Y: Math.round(y * ESC) });
const pol = (pts) => { const p = pts.map(([x, y]) => P(x, y)); return C.Clipper.Orientation(p) ? p : p.reverse(); };
const ret = (x0, y0, x1, y1) => pol([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const elipse = (cx, cy, a, b = a, n = 96) => pol(Array.from({ length: n }, (_, i) => [cx + a * Math.cos((2 * PI * i) / n), cy + b * Math.sin((2 * PI * i) / n)]));
function op(tipo, a, b = [], fill = NZ) {
  if (!a.length) return [];
  const c = new C.Clipper(), s = [];
  c.AddPaths(a, C.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b, C.PolyType.ptClip, true);
  c.Execute(tipo, s, fill, NZ);
  return s;
}
const uni = (a, fill) => op(C.ClipType.ctUnion, a, [], fill);
const dif = (a, b) => (b.length ? op(C.ClipType.ctDifference, a, b) : a);
const inter = (a, b) => (b.length ? op(C.ClipType.ctIntersection, a, b) : []);
function off(paths, d) {
  if (!paths.length || Math.abs(d) < 1e-6) return paths;
  const o = new C.ClipperOffset(3, 0.02 * ESC), s = [];
  o.AddPaths(paths, C.JoinType.jtRound, C.EndType.etClosedPolygon);
  o.Execute(s, d * ESC);
  return s;
}
function tracos(linhas, larg) {
  const o = new C.ClipperOffset(2, 0.02 * ESC), s = [];
  o.AddPaths(linhas.map((l) => l.map(([x, y]) => P(x, y))), C.JoinType.jtRound, C.EndType.etOpenRound);
  o.Execute(s, (larg / 2) * ESC);
  return s;
}
function bb(paths) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths) for (const q of p) { x0 = Math.min(x0, q.X); x1 = Math.max(x1, q.X); y0 = Math.min(y0, q.Y); y1 = Math.max(y1, q.Y); }
  return { x0: x0 / ESC, y0: y0 / ESC, x1: x1 / ESC, y1: y1 / ESC };
}
const areaMm = (p) => C.Clipper.Area(p) / (ESC * ESC);
const area = (paths) => paths.reduce((s, p) => s + areaMm(p), 0);

const num = (v, def, min, max) => { const n = Number(v); return Math.max(min, Math.min(max, v !== null && v !== '' && v !== undefined && Number.isFinite(n) ? n : def)); };
const de = (v, lista) => (lista.includes(v) ? v : lista[0]);
const passo = (v) => Math.round(v / CAMADA) * CAMADA;
const cor = (v, def) => (/^#[0-9a-f]{6}$/i.test(v ?? '') ? v : def);

export function normalizarQuadro(p = {}) {
  const largura = num(p.largura, 180, 100, 250), altura = num(p.altura, 150, 100, 250);
  return {
    fundo: de(p.fundo, FUNDOS), padrao: de(p.padrao, PADROES), forma: de(p.forma, FORMAS_QUADRO), largura, altura,
    moldura: num(p.moldura, 6, 3, 15), furo: !(p.furo === 0 || p.furo === false || p.furo === '0'),
    celula: num(p.celula, 7, 5, 16), linha: num(p.linha, 1, 0.8, 2.4),
    nome: String(p.nome ?? '').trim().slice(0, 30), data: String(p.data ?? '').trim().slice(0, 30), tamNome: num(p.tamanho_nome, 13, 7, 30),
    espBase: passo(num(p.esp_base, 1.2, 0.6, 3)), relevo: passo(num(p.relevo, 0.8, 0.4, 2)),
    metade: passo(num(p.esp_tule, 2.4, 1.6, 4) / 2),
    modo: p.modo === 'ams' ? 'ams' : 'sem_ams', corFundo: cor(p.cor_fundo, '#FFFFFF'), corFoto: cor(p.cor_foto, '#111111'), corTule: cor(p.cor_tule, '#FFFFFF'),
  };
}

function contorno(forma, w, h) {
  const a = w / 2, b = h / 2;
  if (forma === 'Oval') return [elipse(0, 0, a, b, 160)];
  if (forma === 'Coração') {
    const pts = Array.from({ length: 200 }, (_, i) => { const t = (2 * PI * i) / 200; return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]; });
    const ys = pts.map((q) => q[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return off(off([pol(pts.map(([x, y]) => [(x / 16) * a, ((y - y0) / (y1 - y0)) * h - b]))], -2), 2);
  }
  if (forma === 'Arco') {
    const ra = Math.min(a, h * 0.6), pts = [[-a, -b], [a, -b]];
    for (let i = 0; i <= 80; i++) { const t = (PI * i) / 80; pts.push([a * Math.cos(t), b - ra + ra * Math.sin(t)]); }
    return off(off([pol(pts)], -6), 6);
  }
  return off(off([ret(-a, -b, a, b)], -8), 8);
}

/** Zona de texto (em baixo) e janela da foto (o resto), em mm, com o centro do quadro em (0,0). */
export function planoQuadro(parametros) {
  const p = normalizarQuadro(parametros), fora = contorno(p.forma, p.largura, p.altura), dentro = off(fora, -p.moldura), b = bb(dentro);
  const hN = p.nome ? p.tamNome : 0, hD = p.data ? Math.max(5, p.tamNome * 0.5) : 0;
  // nas formas que afunilam, o texto sobe para onde há largura
  const sobe = { Oval: 0.1, Coração: 0.16 }[p.forma] ?? 0, base = b.y0 + (hN || hD ? sobe * p.altura : 0);
  const topoTexto = hN || hD ? base + hN + hD + (hN && hD ? 3 : 0) + 6 : b.y0;
  return { p, fora, dentro, texto: hN || hD ? { base, topo: topoTexto, hN, hD } : null, janela: { x0: b.x0, x1: b.x1, y0: topoTexto, y1: b.y1, l: b.x1 - b.x0, a: b.y1 - topoTexto } };
}

/** Furos do padrão (o material é o que sobra entre eles) ou linhas com espessura, sobre a caixa `b`. */
function padrao(tipo, cel, linha, b, area2d) {
  const furos = [], linhas = [], m = cel * 2, x0 = b.x0 - m, x1 = b.x1 + m, y0 = b.y0 - m, y1 = b.y1 + m;
  if (tipo === 'Favos') {
    const R = cel / Math.sqrt(3), dy = 1.5 * R;
    for (let j = 0, y = y0; y < y1; y += dy, j++) for (let x = x0 + (j % 2) * (cel / 2); x < x1; x += cel) furos.push([x, y, 6, PI / 6, R]);
  } else if (tipo === 'Losangos') {
    const h = cel * 1.5;
    for (let j = 0, y = y0; y < y1; y += h / 2, j++) for (let x = x0 + (j % 2) * (cel / 2); x < x1; x += cel) furos.push([[x - cel / 2, y], [x, y - h / 2], [x + cel / 2, y], [x, y + h / 2]]);
  } else if (tipo === 'Grelha') {
    for (let x = x0; x < x1; x += cel) linhas.push([[x, y0], [x, y1]]);
    for (let y = y0; y < y1; y += cel) linhas.push([[x0, y], [x1, y]]);
  } else if (tipo === 'Triângulos') {
    const h = (cel * Math.sqrt(3)) / 2, D = (y1 - y0) / Math.sqrt(3);
    for (let y = y0; y < y1; y += h) linhas.push([[x0, y], [x1, y]]);
    for (let x = x0 - D; x < x1 + D; x += cel) linhas.push([[x, y0], [x + D, y1]], [[x, y0], [x - D, y1]]);
  } else if (tipo === 'Escamas') {
    const r = cel / 2, arco = (cx, cy) => Array.from({ length: 15 }, (_, i) => { const t = (PI * i) / 14; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; });
    for (let j = 0, y = y0; y < y1; y += r, j++) for (let x = x0 + (j % 2) * r; x < x1; x += cel) linhas.push(arco(x, y));
  } else if (tipo === 'Estrelas') {
    const R = cel;                                                      // estrela de 8 pontas; as pontas tocam-se
    for (let y = y0; y < y1; y += 2 * R) for (let x = x0; x < x1; x += 2 * R) {
      const pts = Array.from({ length: 17 }, (_, i) => { const t = (PI * i) / 8, q = i % 2 ? (R * Math.cos(PI / 4)) / Math.cos(PI / 8) : R; return [x + q * Math.cos(t), y + q * Math.sin(t)]; });
      linhas.push(pts);
    }
  } else if (tipo === 'Ondas') {
    const amp = cel / 2, per = cel * 2.6;
    for (let k = 0, x = x0; x < x1; x += cel, k++) linhas.push(Array.from({ length: Math.ceil((y1 - y0) / (per / 16)) + 1 }, (_, i) => { const y = y0 + (i * per) / 16; return [x + (k % 2 ? -1 : 1) * amp * Math.cos((2 * PI * y) / per), y]; }));
  } else {
    // Voronoi: sementes numa grelha tremida (sempre iguais) e cada célula cortada pelas vizinhas
    const nx = Math.ceil((x1 - x0) / cel) + 1, ny = Math.ceil((y1 - y0) / cel) + 1;
    const rnd = (i, j, k) => { let h = Math.imul(i + 11, 374761393) ^ Math.imul(j + 7, 668265263) ^ Math.imul(k + 3, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const S = (i, j) => [x0 + (i + 0.12 + 0.76 * rnd(i, j, 1)) * cel, y0 + (j + 0.12 + 0.76 * rnd(i, j, 2)) * cel];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const [sx, sy] = S(i, j);
      let c = [[sx - 2 * cel, sy - 2 * cel], [sx + 2 * cel, sy - 2 * cel], [sx + 2 * cel, sy + 2 * cel], [sx - 2 * cel, sy + 2 * cel]];
      for (let a = -2; a <= 2; a++) for (let e = -2; e <= 2; e++) {
        if (!a && !e) continue;
        const [tx, ty] = S(i + a, j + e), nxv = tx - sx, nyv = ty - sy, k = (tx * tx + ty * ty - sx * sx - sy * sy) / 2, f = (q) => q[0] * nxv + q[1] * nyv - k, s = [];
        for (let u = 0; u < c.length; u++) {
          const A = c[u], B = c[(u + 1) % c.length], fa = f(A), fb = f(B);
          if (fa <= 0) s.push(A);
          if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); s.push([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]); }
        }
        c = s;
        if (c.length < 3) break;
      }
      if (c.length > 2) furos.push(c);
    }
  }
  if (linhas.length) return inter(tracos(linhas, linha), area2d);
  const cheios = furos.map((f) => (typeof f[0] === 'number' ? pol(Array.from({ length: f[2] }, (_, i) => [f[0] + f[4] * Math.cos(f[3] + (2 * PI * i) / f[2]), f[1] + f[4] * Math.sin(f[3] + (2 * PI * i) / f[2])])) : pol(f)));
  const o = new C.ClipperOffset(3, 0.02 * ESC), vazios = [];
  for (const q of cheios) { const s = []; o.Clear(); o.AddPaths([q], C.JoinType.jtMiter, C.EndType.etClosedPolygon); o.Execute(s, (-linha / 2) * ESC); vazios.push(...s); }
  return dif(area2d, tipo === 'Voronoi' ? off(off(vazios, -0.5), 0.5) : vazios);
}

/** Texto centrado em (0, cy), com `alt` mm de letra, encolhido até caber dentro de `zona`. */
function textoNaZona(txt, alt, cy, zona, glifo) {
  if (!txt || !glifo) return { paths: [], k: 1 };
  const r = textoParaPaths(txt, alt * 1.2, glifo, true);
  if (!r.length) return { paths: [], k: 1 };
  const b = bb(r), cx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
  let k = Math.min(1, (alt * 1.15) / (b.y1 - b.y0));
  for (let i = 0; i < 40; i++, k *= 0.94) {
    const q = r.map((a) => a.map((v) => ({ X: Math.round((v.X - cx * ESC) * k), Y: Math.round((v.Y - my * ESC) * k + cy * ESC) })));
    const c = bb(q);
    if (area(dif([ret(c.x0, c.y0, c.x1, c.y1)], zona)) < 0.01) return { paths: q, k };
  }
  return { paths: [], k: 0 };
}

const exteriores = (paths) => paths.filter((q) => C.Clipper.Orientation(q));

/**
 * @param vetor  { w, h, mm, aneis } de retratoDaFoto(), ou null (só a moldura e o fundo)
 * @returns {{ p, pecas:[{id,nome,cor,fatias}], tule:Paths|null, largura, altura, alturaTotal, zTroca, soltos, avisos, janela }}
 */
export function construirQuadro(vetor, parametros, glifo = null) {
  const plano = planoQuadro(parametros), { p, fora, dentro, janela: j, texto } = plano, avisos = [];
  const cxj = (j.x0 + j.x1) / 2, cyj = (j.y0 + j.y1) / 2;
  const zonaFoto = inter(off(dentro, 0.4), [ret(j.x0 - 1, j.y0 - (texto ? 0.4 : 1), j.x1 + 1, j.y1 + 1)]);
  let foto = [];
  if (vetor?.aneis?.length) {
    const s = Math.max(j.l / vetor.w, j.a / vetor.h);
    foto = inter(uni(vetor.aneis.map((a) => { const q = []; for (let i = 0; i < a.length; i += 2) q.push(P(cxj + (a[i] - vetor.w / 2) * s, cyj - (a[i + 1] - vetor.h / 2) * s)); return q; }), EO), zonaFoto);
    foto = off(off(foto, -0.3), 0.3);                                  // lascas deixadas pelo recorte da moldura
  }
  // moldura, com argola no topo para pendurar (no coração são duas, uma em cada lóbulo: ao meio tapava a cara)
  const topoEm = (x) => Math.max(...inter(fora, [ret(x - 0.5, 0, x + 0.5, p.altura)]).flat().map((q) => q.Y)) / ESC;
  const pontos = !p.furo ? [] : (p.forma === 'Coração' ? [-p.largura / 4, p.largura / 4] : [0]).map((x) => [x, topoEm(x) - 5.2]);
  const furo = pontos.map(([x, y]) => elipse(x, y, 2, 2, 32));
  const argola = inter(uni(pontos.map(([x, y]) => elipse(x, y, 5, 5, 48))), fora);
  const moldura = dif(uni([...dif(fora, dentro), ...argola]), furo);
  // texto
  let letras = [], faixa = [], risco = [];
  if (texto) {
    faixa = inter(off(dentro, 0.4), [ret(-p.largura, -p.altura, p.largura, j.y0)]);
    const zona = off(dentro, -1.2), yd = texto.base + 2.5 + texto.hD / 2, yn = texto.base + 2.5 + (texto.hD ? texto.hD + 3 : 0) + texto.hN / 2;
    const n = textoNaZona(p.nome, texto.hN, yn, zona, glifo), d = textoNaZona(p.data, texto.hD, yd, zona, glifo);
    letras = uni([...n.paths, ...d.paths]);
    risco = inter(off(dentro, 0.4), [ret(-p.largura, j.y0 - 0.6, p.largura, j.y0 + 0.6)]);
    if (glifo && ((p.nome && n.k * p.tamNome < 5) || (p.data && d.k * texto.hD < 3.5))) avisos.push('O texto ficou muito pequeno para caber: encurta-o ou aumenta o quadro.');
  }
  // moldura + retrato + risco, com as frestas de menos de 0,7 mm tapadas (o bico não as consegue fazer)
  const cheio = dif(off(off(uni([...moldura, ...foto, ...risco]), 0.35), -0.35), furo);
  const pecas = [];
  let alturaTotal, zTroca, soltos = 0;
  if (p.fundo === 'Tule') {
    let r = dif(uni([...cheio, ...dif(faixa, letras)]), furo);
    // pedaços soltos: só ficam os que se agarram bem à mesa (no texto, os miolos das letras ficam sempre que possível)
    const ext = exteriores(r), maior = ext.reduce((a, q) => (areaMm(q) > areaMm(a) ? q : a), ext[0]), fora2 = [];
    for (const q of ext) {
      if (q === maior) continue;
      const c = bb([q]), noTexto = texto && c.y1 < j.y0;
      if (noTexto ? areaMm(q) < 2.5 : !off([q], -0.75).length || areaMm(q) < 8) fora2.push(q); else soltos++;
    }
    if (fora2.length) r = dif(r, off(fora2, 0.05));
    zTroca = p.metade; alturaTotal = 2 * p.metade;
    pecas.push({ id: 'quadro', nome: 'Quadro', cor: p.corFoto, fatias: [{ z0: 0, z1: zTroca, regiao: r }, { z0: zTroca, z1: alturaTotal, regiao: r }] });
    if (soltos > 25) avisos.push(`O retrato tem ${soltos} pedaços soltos. Para não descolarem da mesa, escolhe menos detalhe ou um quadro maior.`);
  } else {
    const b = bb(dentro), rede = padrao(p.padrao, p.celula, p.linha, b, off(dentro, 0.4));
    let topo = dif(uni([...cheio, ...letras]), furo);
    let base = dif(uni([...cheio, ...rede, ...faixa]), furo);
    // pedaços do retrato que caíram no meio de um buraco do padrão: ganham uma travessa até às linhas vizinhas
    for (let v = 1; v <= 4; v++) {
      const ext = exteriores(base), maior = ext.reduce((a, q) => (areaMm(q) > areaMm(a) ? q : a), ext[0]), ilhas = ext.filter((q) => q !== maior);
      if (!ilhas.length) break;
      if (v === 4) { base = dif(base, off(ilhas, 0.05)); topo = dif(topo, off(ilhas, 0.05)); break; }
      const barras = ilhas.map((q) => { const c = bb([q]), y = (c.y0 + c.y1) / 2, e = p.celula * v; return ret(c.x0 - e, y - p.linha / 2, c.x1 + e, y + p.linha / 2); });
      base = dif(uni([...base, ...inter(barras, dentro)]), furo);
    }
    zTroca = p.espBase; alturaTotal = p.espBase + p.relevo;
    pecas.push({ id: 'fundo', nome: 'Fundo', cor: p.corFundo, fatias: [{ z0: 0, z1: zTroca, regiao: base }] },
      { id: 'foto', nome: 'Foto e moldura', cor: p.corFoto, fatias: [{ z0: zTroca, z1: alturaTotal, regiao: topo }] });
  }
  if (vetor?.aneis && !foto.length) avisos.push('A foto ficou sem zonas escuras. Aumenta a quantidade de preto.');
  else if (vetor?.preto > 0.72) avisos.push('A foto ficou quase toda preta. Baixa a quantidade de preto ou apaga o fundo.');
  if (vetor?.aneis?.length && !vetor.semFundo) avisos.push('A foto ainda tem o fundo. Com o fundo apagado, as pessoas destacam-se muito mais.');
  return { p, pecas, tule: p.fundo === 'Tule' ? off(fora, 12) : null, largura: p.largura, altura: p.altura, alturaTotal, zTroca, camadaTroca: Math.round(zTroca / CAMADA) + 1, soltos, avisos, janela: j };
}

export function guiaQuadro(r) {
  const { p } = r, f = (v) => v.toFixed(1).replace('.', ',');
  const L = ['pp3d.pt — Quadro com a tua foto', '', `Tamanho: ${f(p.largura)} × ${f(p.altura)} × ${f(r.alturaTotal)} mm (${p.forma.toLowerCase()})`,
    'Impressão: sem suportes, deitado como vem. Camada de 0,2 mm, também na primeira. Enchimento de 100 %.', ''];
  if (p.fundo === 'Tule') {
    L.push('COM TULE', '',
      `  1. Corta um pedaço de tule com pelo menos ${Math.ceil(p.largura / 10) + 4} × ${Math.ceil(p.altura / 10) + 4} cm. Usa tule de malha aberta (buracos de 1 mm ou mais), que deixa passar o plástico.`,
      `  2. No slicer, põe uma pausa ANTES da camada ${r.camadaTroca} (altura ${f(r.zTroca)} mm).`,
      '  3. Na pausa, estende o tule bem esticado por cima da peça e prende-o à mesa com fita-cola resistente ao calor, à volta.',
      '     Deixa a fita e as pontas do tule longe da peça e do caminho do bico. Não uses molas nem ímanes altos: o bico bate neles.',
      '  4. Retoma a impressão: a segunda metade prende o tule. Fica a ver a primeira camada depois da pausa.',
      '  5. No fim, deixa arrefecer, tira a peça e corta o tule rente à moldura.', '',
      `  Pedaços soltos: ${r.soltos}. São seguros só pelo tule, por isso a primeira camada tem de agarrar bem:`,
      '  mesa limpa com álcool, primeira camada devagar e, se for preciso, cola em stick.');
  } else {
    L.push(`COM PADRÃO (${p.padrao.toLowerCase()})`, '',
      `  Cor do fundo: da mesa até ${f(r.zTroca)} mm. Cor da foto: de ${f(r.zTroca)} mm até ao fim.`,
      p.modo === 'ams' ? '  Com AMS: abre o 3MF e dá um filamento a cada parte ("Fundo" e "Foto e moldura"). Há uma só troca de cor.'
        : `  Sem AMS: põe uma pausa (ou troca de filamento) ANTES da camada ${r.camadaTroca} e muda para a cor da foto.`,
      '  O retrato assenta todo no fundo: não tem pedaços soltos.');
  }
  if (p.furo) L.push('', p.forma === 'Coração' ? 'Pendurar: tem dois furos de 4 mm em cima, para dois pregos ou um fio.' : 'Pendurar: a argola do topo tem um furo de 4 mm, para um prego ou um gancho.');
  if (r.avisos.length) L.push('', 'Avisos:', ...r.avisos.map((a) => `  ! ${a}`));
  return L.join('\r\n') + '\r\n';
}

// peças usadas também pelo stencil (app/stencilFoto.js)
export { uni, dif, inter, off, tracos, ret, elipse, bb, areaMm, exteriores, textoNaZona, contorno, num, de, passo, cor, P };
