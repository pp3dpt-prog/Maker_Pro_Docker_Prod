/**
 * Fotografia → retrato a preto e branco, com poucos detalhes e todos imprimíveis
 * (Quadro com a tua Foto, app/quadroFoto.js).
 *
 *   foto → enquadrada na janela do quadro → cinzento com o contraste esticado
 *        → sombras + traços (XDoG: diferença de gaussianas com limiar)
 *        → limpeza: traços com largura mínima, sem pontinhos nem furinhos
 *        → contornos (potrace)
 *
 * Tudo o que é "tamanho" está em mm da peça impressa, por isso o resultado é o mesmo
 * num quadro de 12 cm ou de 25 cm: nada mais fino do que a impressora consegue fazer.
 * Determinístico: a pré-visualização e o download dão o mesmo.
 */
import Jimp from 'jimp';
import { tracar } from './vetor.js';

const LADO_PX = 900;             // lado maior da janela, em píxeis de trabalho
const TRACO_MIN = 0.8;           // mm: largura mínima de um traço (2 linhas de um bico de 0,4)

/** Por nível de detalhe: suavização (mm), área mínima de um pedaço preto e de um buraco (mm²). */
export const DETALHES = {
  Pouco: { sigma: 1.0, ilha: 30, furo: 8 },
  Médio: { sigma: 0.7, ilha: 12, furo: 4 },
  Muito: { sigma: 0.45, ilha: 5, furo: 2 },
};

const num = (v, def, min, max) => { const n = Number(v); return Math.max(min, Math.min(max, v !== null && v !== '' && Number.isFinite(n) ? n : def)); };

export function opcoesRetrato(p = {}) {
  return {
    larguraMm: num(p.janela_l, 180, 40, 400), alturaMm: num(p.janela_a, 140, 40, 400),
    detalhe: DETALHES[p.detalhe] ? p.detalhe : 'Médio',
    preto: num(p.preto, 0, -50, 50),
    zoom: num(p.zoom, 100, 50, 300), posX: num(p.pos_x, 0, -100, 100), posY: num(p.pos_y, 0, -100, 100),
    espelhar: Number(p.espelhar) === 1 || p.espelhar === true,
    contorno: !(p.contorno === 0 || p.contorno === false || p.contorno === '0'),
    // no tule cada pedaço solto tem de se agarrar sozinho à mesa: só ficam os maiores
    // altura da janela que a pessoa ocupa: deixa espaço para a argola e para a curva (ou a reentrância) de cima
    ocupa: p.ocupa > 0 ? num(p.ocupa, 0.92, 0.3, 1) : p.forma === 'Coração' ? Math.max(0.5, 0.97 - (0.22 * num(p.altura, 150, 100, 250)) / num(p.janela_a, 140, 40, 400)) : ({ Oval: 0.86, Arco: 0.9 }[p.forma] ?? 0.92),
    solto: String(p.fundo ?? '').toLowerCase() === 'tule',
  };
}

/** Gaussiana aproximada por 3 médias móveis (rápida para qualquer sigma). */
function desfocar(src, W, H, sigma) {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  let a = Float32Array.from(src), b = new Float32Array(W * H);
  const passo = (de, para, n, m, sn, sm) => {
    const k = 1 / (2 * r + 1);
    for (let j = 0; j < m; j++) {
      const o = j * sm, ult = o + (n - 1) * sn;
      let s = de[o] * r;
      for (let i = 0; i <= r; i++) s += de[o + Math.min(i, n - 1) * sn];
      for (let i = 0; i < n; i++) {
        para[o + i * sn] = s * k;
        s += (i + r + 1 < n ? de[o + (i + r + 1) * sn] : de[ult]) - (i - r >= 0 ? de[o + (i - r) * sn] : de[o]);
      }
    }
  };
  for (let v = 0; v < 3; v++) { passo(a, b, W, H, 1, W); passo(b, a, H, W, W, 1); }
  return a;
}

/** Tira as manchas de valor `alvo` com menos de `minPx` (4-vizinhança); `guardar(px)` pode salvá-las. */
function tirarManchas(m, W, H, alvo, minPx) {
  const visto = new Uint8Array(W * H), fila = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (visto[s] || m[s] !== alvo) continue;
    let n = 0, borda = false; fila[n++] = s; visto[s] = 1;
    for (let i = 0; i < n; i++) {
      const q = fila[i], x = q % W, y = (q - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) borda = true;
      if (x > 0 && !visto[q - 1] && m[q - 1] === alvo) { visto[q - 1] = 1; fila[n++] = q - 1; }
      if (x < W - 1 && !visto[q + 1] && m[q + 1] === alvo) { visto[q + 1] = 1; fila[n++] = q + 1; }
      if (y > 0 && !visto[q - W] && m[q - W] === alvo) { visto[q - W] = 1; fila[n++] = q - W; }
      if (y < H - 1 && !visto[q + W] && m[q + W] === alvo) { visto[q + W] = 1; fila[n++] = q + W; }
    }
    // na borda a mancha continua por baixo da moldura: basta um terço do tamanho
    if (n < (borda ? minPx / 3 : minPx)) for (let i = 0; i < n; i++) m[fila[i]] = 1 - alvo;
  }
}

/** Distância² ao píxel mais próximo com valor `alvo` (Felzenszwalb), para engrossar/afinar em círculo. */
function distancia2(m, W, H, alvo) {
  const INF = 1e9, d = new Float32Array(W * H), n = Math.max(W, H);
  const f = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1);
  for (let i = 0; i < W * H; i++) d[i] = m[i] === alvo ? 0 : INF;
  const linha = (o, s, c) => {
    for (let i = 0; i < c; i++) f[i] = d[o + i * s];
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < c; q++) {
      let t = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      while (k > 0 && t <= z[k]) { k--; t = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); }
      if (t <= z[k]) { v[k] = q; z[k + 1] = INF; } else { k++; v[k] = q; z[k] = t; z[k + 1] = INF; }
    }
    k = 0;
    for (let q = 0; q < c; q++) { while (z[k + 1] < q) k++; d[o + q * s] = (q - v[k]) ** 2 + f[v[k]]; }
  };
  for (let x = 0; x < W; x++) linha(x, W, H);
  for (let y = 0; y < H; y++) linha(y * W, 1, W);
  return d;
}
const engrossar = (m, W, H, r) => { const d = distancia2(m, W, H, 1); return m.map((_, i) => (d[i] <= r * r ? 1 : 0)); };
const afinar = (m, W, H, r) => { const d = distancia2(m, W, H, 0); return m.map((_, i) => (d[i] > r * r ? 1 : 0)); };

/** Caixa do que não é transparente { x0, y0, x1, y1 } em píxeis da foto, ou null se a foto tem fundo. */
function caixaDaPessoa(img) {
  const W = img.getWidth(), H = img.getHeight(), d = img.bitmap.data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1, transp = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (d[(y * W + x) * 4 + 3] < 128) { transp++; continue; }
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return transp > W * H * 0.02 && x1 > x0 && y1 > y0 ? { x0, y0, x1: x1 + 1, y1: y1 + 1 } : null;
}

/** Foto (já lida pelo Jimp) → { w, h, mm, aneis } com os contornos do preto em píxeis; mm = mm por píxel. */
export async function retratoDaFoto(img, opts) {
  const o = opts, det = DETALHES[o.detalhe];
  const mm = Math.max(o.larguraMm, o.alturaMm) / LADO_PX;
  const W = Math.round(o.larguraMm / mm), H = Math.round(o.alturaMm / mm);
  // 1. enquadrar: com fundo, a foto enche a janela; sem fundo, a pessoa fica inteira e assente em baixo.
  //    O zoom e a posição mexem a partir daí.
  const iw = img.getWidth(), ih = img.getHeight(), pessoa = caixaDaPessoa(img);
  const k = (pessoa ? Math.min((H * o.ocupa) / (pessoa.y1 - pessoa.y0), (W * 0.98) / (pessoa.x1 - pessoa.x0)) : Math.max(W / iw, H / ih)) * (o.zoom / 100);
  const dw = Math.max(1, Math.round(iw * k)), dh = Math.max(1, Math.round(ih * k));
  const foto = img.clone().resize(dw, dh, Jimp.RESIZE_BILINEAR);
  if (o.espelhar) foto.mirror(true, false);
  // posição −100…100: percorre a folga da foto; se a foto for mais pequena, percorre a janela
  let ox = (W - dw) / 2 + (o.posX / 100) * (Math.abs(dw - W) / 2 + W * 0.15);
  let oy = (H - dh) / 2 + (o.posY / 100) * (Math.abs(dh - H) / 2 + H * 0.15);
  if (pessoa) {
    const espelho = (x) => (o.espelhar ? iw - x : x), cx = (espelho(pessoa.x0) + espelho(pessoa.x1)) / 2;
    const cortada = pessoa.y1 > ih * 0.985;                       // o corpo sai da foto por baixo → encosta à moldura
    ox = W / 2 - cx * k + (o.posX / 100) * W * 0.5;
    oy = (cortada ? H + 2 - pessoa.y1 * k : (H * (1 + (1 - o.ocupa) * 0.5)) / 2 - ((pessoa.y0 + pessoa.y1) / 2) * k) + (o.posY / 100) * H * 0.5;
  }
  ox = Math.round(ox); oy = Math.round(oy);
  const d = foto.bitmap.data, gente = new Uint8Array(W * H), g = new Float32Array(W * H);
  let transp = 0, dentro = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, fx = x - ox, fy = y - oy;
    g[i] = 1;
    if (fx < 0 || fy < 0 || fx >= dw || fy >= dh) continue;
    const j = (fy * dw + fx) * 4, a = d[j + 3] / 255; dentro++;
    if (a < 0.5) { transp++; continue; }
    gente[i] = 1; g[i] = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255;
  }
  const semFundo = transp > dentro * 0.02;
  // 2. contraste: do 2.º ao 98.º percentil de quem está na foto (o fundo apagado não conta)
  const hist = new Int32Array(256); let tot = 0;
  for (let i = 0; i < W * H; i++) if (gente[i]) { hist[Math.round(g[i] * 255)]++; tot++; }
  if (tot < W * H * 0.01) throw Object.assign(new Error('A foto ficou fora da janela. Ajusta o zoom e a posição.'), { status: 400 });
  const perc = (q) => { let s = 0; for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= tot * q) return v / 255; } return 1; };
  const lo = perc(0.02), hi = Math.max(lo + 0.1, perc(0.98)), med = Math.max(0.15, Math.min(0.85, (perc(0.5) - lo) / (hi - lo)));
  const gama = Math.max(0.6, Math.min(1.6, Math.log(0.55) / Math.log(med)));     // foto escura ou clara: o tom do meio fica sempre igual
  for (let i = 0; i < W * H; i++) g[i] = gente[i] ? Math.pow(Math.max(0, Math.min(1, (g[i] - lo) / (hi - lo))), gama) : 1;
  // 3. sombras + traços
  const sg = det.sigma / mm, a = desfocar(g, W, H, sg), b = desfocar(g, W, H, sg * 1.8), largo = desfocar(g, W, H, 14 / mm);
  const limiar = 0.42 + o.preto / 160;
  let m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (!gente[i]) continue;
    const local = 0.35 * (0.55 - Math.max(0.25, Math.min(0.85, largo[i])));      // compensa metade da cara à sombra
    m[i] = a[i] + 5 * (a[i] - b[i]) + local < limiar ? 1 : 0;
  }
  // 4. contorno das pessoas, quando o fundo foi apagado (roupa e pele claras perdiam-se)
  if (semFundo && o.contorno) {
    const dist = distancia2(gente, W, H, 0), r = (TRACO_MIN * 1.25) / mm;
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = (i - x) / W;
      if (gente[i] && dist[i] <= r * r && x - ox > 1 && y - oy > 1 && ox + dw - x > 2 && oy + dh - y > 2) m[i] = 1;
    }
  }
  // 5. limpeza: arredondar, tapar frestas, engrossar o que é fino, tirar pontinhos e furinhos
  const r = TRACO_MIN / 2 / mm, ilha = (o.solto ? det.ilha * 1.6 : det.ilha) / (mm * mm), furo = det.furo / (mm * mm);
  tirarManchas(m, W, H, 1, 1.5 / (mm * mm));
  m = engrossar(m, W, H, 0.3 / mm); m = afinar(m, W, H, 0.2 / mm);
  m = engrossar(afinar(m, W, H, r), W, H, r);
  m = afinar(engrossar(m, W, H, 0.25 / mm), W, H, 0.25 / mm);
  tirarManchas(m, W, H, 0, furo); tirarManchas(m, W, H, 1, ilha);
  let pretos = 0; for (let i = 0; i < W * H; i++) pretos += m[i];
  const aneis = pretos ? (await tracar(m, W, H, 0.35)).map((an) => an.map((v) => Math.round(v * 10) / 10)) : [];
  return { tipo: 'retrato', w: W, h: H, mm, preto: pretos / (W * H), semFundo, aneis };
}
