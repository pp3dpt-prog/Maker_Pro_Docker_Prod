/**
 * Termoformagem / Prensagem manual — partilhado TAL E QUAL entre o backend
 * (Maker_Pro_Docker_Prod/app/termoformagem.js) e o frontend (Maker_Pro_Frontend_Prod/
 * lib/termoformagem.js): a pré-visualização no browser é exatamente o que sai no download.
 *
 * Dois modelos (params.modelo, ou o gerador do design):
 *
 *  • "kit" (gerador termoformagem-molde) — kit de molde para folha de plástico comprada
 *    (PETG/PVC/acetato): molde macho, molde fêmea e moldura em 2 peças
 *    (com pinos) para prender a folha. A forma vem de uma imagem/SVG carregada ou de uma
 *    forma pronta (app/formasTermo.js). Com imagem a várias cores, as cores (menos a de fundo)
 *    podem sair em RELEVO por cima da forma.
 *
 *  • "enfeite" (gerador termoformagem-enfeite) — enfeite em 2 metades iguais, com a folha
 *    IMPRESSA em rede (malha hexagonal) e um contorno liso para unir à outra metade: moldes em
 *    cúpula e duas folhas. No topo, cada folha tem MEIO GARGALO roscado (meio cilindro deitado,
 *    face plana na mesa): com as metades costas com costas formam um gargalo inteiro, onde
 *    enrosca a tampa (rosca fêmea) com argola — junta as duas metades e serve para pendurar.
 *    Em baixo, uma DOBRADIÇA de encaixe: cada folha acaba num "nó" (cilindro deitado, impresso
 *    com a folha) e uma peça à parte, com dois furos paralelos, encaixa nos dois nós — tirando a
 *    tampa, as metades abrem por cima como uma concha; se a peça partir, imprime-se outra.
 *
 * Geometria em "fatias" (regiões 2D do Clipper extrudidas em z — vetorGeom.js:
 * fatiasParaTriangulos). Inclinações e cúpulas são aproximadas por muitas fatias finas (o mesmo
 * "staircase" com que o slicer imprime superfícies inclinadas).
 *
 * Uso MANUAL: a folha aquece-se com um secador/soprador e os dois moldes prensam-se à mão —
 * não há vácuo, por isso os moldes não têm furos de ventilação.
 *
 * Molde fêmea: imprime-se com a cavidade virada para cima e depois VIRA-SE por cima do macho
 * (rotação de 180° em torno do eixo Y: x → −x, z → −z). Por isso a cavidade é o macho
 * ESPELHADO em x e INVERTIDO em z (junto à base da fêmea fica o topo do macho), alargado da
 * espessura da folha. Pinos nos cantos do macho entram em furos na fêmea e alinham os dois.
 */
import ClipperLib from 'clipper-lib';
import { fatiasParaTriangulos } from './vetorGeom.js';
import { formaPronta, FORMAS_TERMO } from './formasTermo.js';

const ESC = 1000; // Clipper em inteiros: 1 unidade = 1 µm
const C = ClipperLib;
const FILL_NZ = C.PolyFillType.pftNonZero;
const FILL_EO = C.PolyFillType.pftEvenOdd;
const TAU = Math.PI * 2;

function executar(tipo, sujeito, recorte = [], fill = FILL_NZ) {
  const c = new C.Clipper();
  if (sujeito.length) c.AddPaths(sujeito, C.PolyType.ptSubject, true);
  if (recorte.length) c.AddPaths(recorte, C.PolyType.ptClip, true);
  const sol = new C.Paths();
  c.Execute(tipo, sol, fill, fill);
  return sol;
}
const uniao = (a, b = [], fill = FILL_NZ) => executar(C.ClipType.ctUnion, a, b, fill);
const diferenca = (a, b) => (b.length && a.length ? executar(C.ClipType.ctDifference, a, b) : a);
const intersecao = (a, b) => (a.length && b.length ? executar(C.ClipType.ctIntersection, a, b) : []);

function offset(paths, mm, arcoMm = 0.05) {
  if (!paths.length || Math.abs(mm) < 1e-4) return paths;
  const co = new C.ClipperOffset(2, arcoMm * ESC);
  co.AddPaths(paths, C.JoinType.jtRound, C.EndType.etClosedPolygon);
  const out = new C.Paths();
  co.Execute(out, mm * ESC);
  return out;
}
const area = (paths) => paths.reduce((s, q) => s + C.Clipper.Area(q), 0) / (ESC * ESC);

function aneisParaPaths(aneis, s, H) {
  return aneis.map(a => {
    const p = [];
    for (let i = 0; i < a.length; i += 2) p.push({ X: Math.round(a[i] * s * ESC), Y: Math.round((H - a[i + 1]) * s * ESC) });
    return p;
  });
}

const P = (x, y) => ({ X: Math.round(x * ESC), Y: Math.round(y * ESC) });
function circulo(cx, cy, r, seg = 24) {
  const p = [];
  for (let i = 0; i < seg; i++) { const a = (i / seg) * TAU; p.push(P(cx + r * Math.cos(a), cy + r * Math.sin(a))); }
  return p;
}
function bbox(paths) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of paths) for (const pt of q) {
    if (pt.X < minX) minX = pt.X; if (pt.X > maxX) maxX = pt.X;
    if (pt.Y < minY) minY = pt.Y; if (pt.Y > maxY) maxY = pt.Y;
  }
  return { minX: minX / ESC, minY: minY / ESC, maxX: maxX / ESC, maxY: maxY / ESC, w: (maxX - minX) / ESC, h: (maxY - minY) / ESC };
}
const retangulo = (minX, minY, maxX, maxY) => [[P(minX, minY), P(maxX, minY), P(maxX, maxY), P(minX, maxY)]];
/** Espelho em x (x → −x), mantendo a orientação dos anéis. */
const espelhoX = (paths) => paths.map(q => q.map(p => ({ X: -p.X, Y: p.Y })).reverse());

const num = (v, def, min, max) => {
  const n = Number(v);
  return Math.max(min, Math.min(max, Number.isFinite(n) ? n : def));
};
const liga = (v, def) => (v === undefined || v === null || v === '' ? def : !(v === 0 || v === '0' || v === false || v === 'nao'));

export const FAMILIA_TERMO = 'termoformagem';
export const GERADOR_KIT = 'termoformagem-molde';
export const GERADOR_ENFEITE = 'termoformagem-enfeite';

/** Rosca do parafuso/porca do enfeite (mm). Impressa de pé: aguenta bem em PLA/PETG. */
export const ROSCA = { dMaior: 8, passo: 2, prof: 1.0, folga: 0.25, seg: 64 };
/** Rosca do gargalo do enfeite (meio gargalo em cada metade) e da tampa com argola. */
export const ROSCA_GARGALO = { dMaior: 12, passo: 2, prof: 1.0, folga: 0.3, seg: 96 };

export function termoGeometria(p, modeloForcado = null) {
  const modelo = modeloForcado ?? (p?.modelo === 'enfeite' ? 'enfeite' : 'kit');
  const enfeite = modelo === 'enfeite';
  const alturaMm = num(p?.altura_mm, enfeite ? 18 : 20, 5, 50);
  return {
    modelo,
    fonte: p?.fonte === 'imagem' ? 'imagem' : p?.fonte === 'pronta' ? 'pronta' : null,
    forma: typeof p?.forma === 'string' && FORMAS_TERMO[p.forma] ? p.forma : (enfeite ? 'bola_natal' : 'coracao'),
    larguraMm: num(p?.largura_mm, enfeite ? 80 : 60, 20, 200),
    alturaMm,                                                    // profundidade da forma (altura do macho)
    perfil: enfeite ? 'cupula' : (p?.perfil === 'cupula' ? 'cupula' : 'saida'),
    espChapaMm: enfeite ? num(p?.espessura_folha_mm, 0.8, 0.4, 2) : num(p?.espessura_chapa_mm, 0.5, 0.2, 2),
    contornoMm: num(p?.contorno_mm, enfeite ? 14 : 10, 5, 30),   // margem lisa à volta da forma
    espBaseMm: num(p?.espessura_base_mm, 4, 2, 10),
    draftGraus: num(p?.draft_graus, 5, 0, 15),
    raioTopoMm: Math.min(num(p?.raio_topo_mm, 1.5, 0, 4), alturaMm * 0.4),
    relevoMm: enfeite ? 0 : num(p?.relevo_mm, 0, 0, 8),          // cores em relevo por cima da forma (só imagem)
    pinos: liga(p?.pinos, true),
    molduraLargMm: num(p?.moldura_largura_mm, 18, 10, 35),
    molduraEspMm: num(p?.espessura_moldura_mm, 4, 2, 8),
    // enfeite
    abaMm: num(p?.aba_mm, 6, 3, 15),                             // contorno liso da folha (união das metades)
    celulaMm: num(p?.celula_mm, 6, 3, 15),                       // malha hexagonal da folha
    hasteMm: num(p?.haste_mm, 1.2, 0.8, 3),
    bossMm: num(p?.altura_rosca_mm, 5, 3, 10),                   // altura do reforço da rosca na lingueta
    dobradica: enfeite ? liga(p?.dobradica, true) : false,       // dobradiça de encaixe em baixo (nós + peça)
    gargaloMm: num(p?.gargalo_mm, 9, 6, 15),                     // comprimento roscado do gargalo (= fundo da tampa)
    bordaMarcaMm: num(p?.marca_borda_mm, 0.5, 0, 3),             // contorno cheio à volta do texto/SVG na rede
    marcaA: enfeite ? marcaCfg(p, 'a') : null,                   // texto/SVG na rede da metade A
    marcaB: enfeite ? marcaCfg(p, 'b') : null,                   // … e da metade B
  };
}

// ── Texto / SVG na rede (enfeite) ───────────────────────────────────────────

/**
 * Fontes do texto na rede: só as que existem nos DOIS lados — .ttf no backend (fonts/) e
 * typeface .json no frontend (public/fonts/, gerado do mesmo .ttf por scripts/download-fonts.mjs).
 */
export const FONTES_TERMO = [
  { id: 'Lobster', nome: 'Lobster', ttf: 'Lobster-Regular.ttf', json: 'Lobster' },
  { id: 'Pacifico', nome: 'Pacifico', ttf: 'Pacifico-Regular.ttf', json: 'Pacifico' },
  { id: 'Chewy', nome: 'Chewy', ttf: 'Chewy-Regular.ttf', json: 'Chewy' },
  { id: 'Luckiest Guy', nome: 'Luckiest Guy', ttf: 'LuckiestGuy-Regular.ttf', json: 'Luckiest_Guy' },
  { id: 'Sigmar One', nome: 'Sigmar One', ttf: 'SigmarOne-Regular.ttf', json: 'Sigmar_One' },
  { id: 'Baloo 2', nome: 'Baloo 2', ttf: 'Baloo2-SemiBold.ttf', json: 'Baloo2' },
  { id: 'Anton', nome: 'Anton', ttf: 'Anton-Regular.ttf', json: 'Anton' },
  { id: 'Oswald', nome: 'Oswald', ttf: 'Oswald-Bold.ttf', json: 'Oswald_Bold' },
  { id: 'Open Sans', nome: 'Open Sans', ttf: 'OpenSans-Regular.ttf', json: 'Open_Sans' },
  { id: 'Racing Sans One', nome: 'Racing Sans One', ttf: 'RacingSansOne-Regular.ttf', json: 'Racing_Sans_One' },
  { id: 'Gloria Hallelujah', nome: 'Gloria Hallelujah', ttf: 'GloriaHallelujah.ttf', json: 'Gloria_Hallelujah' },
  { id: 'Amarante', nome: 'Amarante', ttf: 'Amarante-Regular.ttf', json: 'Amarante' },
  { id: 'Aladin', nome: 'Aladin', ttf: 'Aladin-Regular.ttf', json: 'Aladin' },
  { id: 'Press Start 2P', nome: 'Press Start 2P', ttf: 'PressStart2P-Regular.ttf', json: 'Press_Start_2P' },
];
export const FONTE_TERMO_PADRAO = 'Lobster';
export const fonteTermo = (id) => FONTES_TERMO.find(f => f.id === id) ?? FONTES_TERMO.find(f => f.id === FONTE_TERMO_PADRAO);

/** Configuração do texto/SVG de uma metade ('a' ou 'b'), a partir dos params marca_<lado>_*. */
function marcaCfg(p, lado) {
  const k = (n) => p?.[`marca_${lado}_${n}`];
  const tipo = k('tipo') === 'texto' ? 'texto' : k('tipo') === 'svg' ? 'svg' : 'nenhum';
  return {
    tipo,
    texto: String(k('texto') ?? '').replace(/\r/g, '').split('\n').slice(0, 3).map(l => l.slice(0, 30)).join('\n'),
    fonte: fonteTermo(k('fonte')).id,
    tamanhoMm: num(k('tamanho_mm'), 16, 5, 80),
    larguraMm: num(k('largura_mm'), 40, 5, 200),
    xMm: num(k('x_mm'), 0, -100, 100),
    yMm: num(k('y_mm'), 0, -100, 100),
    rotGraus: num(k('rot'), 0, -180, 180),
    imagePath: typeof k('image_path') === 'string' ? k('image_path') : null,
  };
}

/** Achata comandos de contorno (M/L/Q/C/Z, unidades do em, y para cima) em anéis de pontos. */
function comandosParaAneis(cmds, ox, oy, esc, passos) {
  const aneis = [];
  let anel = null, x = 0, y = 0;
  const pt = (px, py) => anel.push(P(ox + px * esc, oy + py * esc));
  for (const c of cmds) {
    if (c.type === 'M') { if (anel && anel.length > 2) aneis.push(anel); anel = []; x = c.x; y = c.y; pt(x, y); continue; }
    if (!anel) { anel = []; pt(x, y); }
    if (c.type === 'L') { x = c.x; y = c.y; pt(x, y); }
    else if (c.type === 'Q') {
      for (let i = 1; i <= passos; i++) {
        const t = i / passos, u = 1 - t;
        pt(u * u * x + 2 * u * t * c.x1 + t * t * c.x, u * u * y + 2 * u * t * c.y1 + t * t * c.y);
      }
      x = c.x; y = c.y;
    } else if (c.type === 'C') {
      for (let i = 1; i <= passos; i++) {
        const t = i / passos, u = 1 - t;
        pt(u * u * u * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
          u * u * u * y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y);
      }
      x = c.x; y = c.y;
    } else if (c.type === 'Z') { if (anel.length > 2) aneis.push(anel); anel = null; }
  }
  if (anel && anel.length > 2) aneis.push(anel);
  return aneis;
}

/**
 * Texto → regiões Clipper (mm). `glifo(ch)` devolve { avanco, cmds } em unidades do em (y para
 * cima) ou null se a fonte não tiver o carácter. Até 3 linhas, centradas; sem kerning (igual nos
 * dois lados: backend com opentype.js + .ttf, frontend com o .json typeface).
 */
export function textoParaPaths(texto, tamanhoMm, glifo, final = true) {
  const passos = final ? 10 : 5;
  const linhas = String(texto ?? '').split('\n').map(l => l.trim()).filter(Boolean);
  if (!linhas.length) return [];
  const espaco = glifo(' ')?.avanco ?? 0.3;
  const largura = (l) => [...l].reduce((s, ch) => s + (glifo(ch)?.avanco ?? espaco), 0);
  const entre = 1.15;                                        // distância entre linhas (em)
  const aneis = [];
  linhas.forEach((l, i) => {
    let x = -largura(l) / 2;
    const y = ((linhas.length - 1) / 2 - i) * entre;
    for (const ch of l) {
      const gl = glifo(ch);
      if (gl?.cmds?.length) aneis.push(...comandosParaAneis(gl.cmds, 0, 0, tamanhoMm, passos).map(a => a.map(q => ({ X: q.X + Math.round(x * tamanhoMm * ESC), Y: q.Y + Math.round(y * tamanhoMm * ESC) }))));
      x += gl?.avanco ?? espaco;
    }
  });
  return uniao(aneis, [], FILL_NZ);
}

/** Fonte typeface .json (frontend, public/fonts) → glifo(ch). "q x1 y1 x y", "b x1 y1 x2 y2 x y". */
export function glifoDeTypeface(data) {
  const res = data?.resolution || 1000;
  const cache = new Map();
  return (ch) => {
    if (cache.has(ch)) return cache.get(ch);
    const gl = data?.glyphs?.[ch];
    let r = null;
    if (gl) {
      const t = String(gl.o ?? '').trim().split(/\s+/).filter(Boolean);
      const cmds = [];
      let i = 0;
      const n = () => Number(t[i++]) / res;
      while (i < t.length) {
        const op = t[i++];
        if (op === 'm') cmds.push({ type: 'M', x: n(), y: n() });
        else if (op === 'l') cmds.push({ type: 'L', x: n(), y: n() });
        else if (op === 'q') cmds.push({ type: 'Q', x1: n(), y1: n(), x: n(), y: n() });
        else if (op === 'b') cmds.push({ type: 'C', x1: n(), y1: n(), x2: n(), y2: n(), x: n(), y: n() });
        else if (op === 'z') cmds.push({ type: 'Z' });
      }
      r = { avanco: (gl.ha ?? 0) / res, cmds };
    }
    cache.set(ch, r);
    return r;
  };
}

/** Fonte opentype.js (backend, .ttf em fonts/) → glifo(ch). glyph.path está em unidades da fonte, y para cima. */
export function glifoDeOpentype(font) {
  const k = 1 / font.unitsPerEm;
  const cache = new Map();
  return (ch) => {
    if (cache.has(ch)) return cache.get(ch);
    let r = null;
    if (font.hasChar(ch)) {
      const gl = font.charToGlyph(ch);
      const cmds = (gl.path?.commands ?? []).map(c => (c.type === 'Z' ? { type: 'Z' } : {
        type: c.type, x: c.x * k, y: c.y * k,
        ...(c.x1 !== undefined ? { x1: c.x1 * k, y1: c.y1 * k } : {}),
        ...(c.x2 !== undefined ? { x2: c.x2 * k, y2: c.y2 * k } : {}),
      }));
      r = { avanco: (gl.advanceWidth ?? 0) * k, cmds };
    }
    cache.set(ch, r);
    return r;
  };
}

/** SVG/imagem vetorizada → regiões Clipper (mm), com a largura pedida. */
export function svgParaPaths(vetor, larguraMm) {
  if (!vetor?.silhueta?.length) return [];
  const bb = vetor.ancoras?.bbox;
  const larguraPx = bb ? Math.max(1, bb[2] - bb[0] + 1) : vetor.w;
  return uniao(aneisParaPaths(vetor.silhueta, larguraMm / larguraPx, vetor.h), [], FILL_EO);
}

/** Centra no (0,0), roda e desloca para (x, y) — coordenadas da folha (centro da forma). */
function posicionarMarca(paths, cfg) {
  if (!paths.length) return [];
  const { minX, minY, maxX, maxY } = bbox(paths);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const a = (cfg.rotGraus * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
  return paths.map(q => q.map(pt => {
    const x = pt.X / ESC - cx, y = pt.Y / ESC - cy;
    return P(cfg.xMm + x * co - y * si, cfg.yMm + x * si + y * co);
  }));
}

/** Regiões (mm) do texto/SVG de uma metade, já posicionadas; [] se não houver. */
function marcaDaMetade(cfg, fontes, final) {
  if (!cfg || cfg.tipo === 'nenhum') return [];
  let bruto = [];
  if (cfg.tipo === 'texto' && cfg.texto.trim() && fontes?.glifo) bruto = textoParaPaths(cfg.texto, cfg.tamanhoMm, fontes.glifo, final);
  else if (cfg.tipo === 'svg' && fontes?.vetor) bruto = svgParaPaths(fontes.vetor, cfg.larguraMm);
  return posicionarMarca(bruto, cfg);
}

// ── Silhueta ────────────────────────────────────────────────────────────────

/** Silhueta (e regiões de relevo) em mm, centradas na origem. */
function fonteForma(vetor, g) {
  const usaImagem = g.fonte === 'imagem' || (g.fonte === null && vetor);
  if (usaImagem) {
    if (!vetor) throw Object.assign(new Error('Carrega uma imagem/SVG ou escolhe uma forma pronta.'), { status: 400 });
    const bb = vetor.ancoras?.bbox;
    const larguraPx = bb ? Math.max(1, bb[2] - bb[0] + 1) : vetor.w;
    const s = g.larguraMm / larguraPx;
    const H = vetor.h;
    let silhueta = uniao(aneisParaPaths(vetor.silhueta, s, H), [], FILL_EO);
    if (!silhueta.length) throw Object.assign(new Error('Não foi possível extrair uma forma da imagem/SVG carregado.'), { status: 400 });
    // cores: a de maior área é o "fundo" da forma; as outras podem sair em relevo
    const cores = (vetor.cores ?? []).map(c => uniao(aneisParaPaths(c.aneis, s, H), [], FILL_EO)).filter(r => r.length);
    let relevo = [];
    if (cores.length > 1) {
      const iFundo = cores.reduce((m, r, i) => (area(r) > area(cores[m]) ? i : m), 0);
      relevo = uniao(cores.filter((_, i) => i !== iFundo).flat());
    }
    const { minX, minY, maxX, maxY } = bbox(silhueta);
    const dx = Math.round(((minX + maxX) / 2) * ESC), dy = Math.round(((minY + maxY) / 2) * ESC);
    const mv = (paths) => paths.map(q => q.map(pt => ({ X: pt.X - dx, Y: pt.Y - dy })));
    return { silhueta: mv(silhueta), relevo: mv(relevo), origem: 'imagem' };
  }
  return { silhueta: formaPronta(g.forma, g.larguraMm), relevo: [], origem: 'pronta' };
}

/** Raio da maior circunferência inscrita (aprox.): o maior recuo que ainda deixa forma. */
function raioInscrito(sil) {
  let lo = 0, hi = Math.max(bbox(sil).w, bbox(sil).h) / 2;
  for (let k = 0; k < 14; k++) {
    const m = (lo + hi) / 2;
    if (offset(sil, -m, 0.3).length) lo = m; else hi = m;
  }
  return lo;
}

// ── Macho: secção a cada altura ──────────────────────────────────────────────

/** Recuo do contorno do macho à altura z (0 = base da forma). */
function recuoNaAltura(z, g, rIn) {
  if (g.perfil === 'cupula') {
    const t = Math.min(0.995, Math.max(0, z / g.alturaMm));
    return rIn * (1 - Math.sqrt(1 - t * t));
  }
  const draft = z * Math.tan((g.draftGraus * Math.PI) / 180);
  const zFilete = g.alturaMm - g.raioTopoMm;
  if (g.raioTopoMm <= 0 || z <= zFilete) return draft;
  const t = (z - zFilete) / g.raioTopoMm;
  return draft + g.raioTopoMm * (1 - Math.cos((t * Math.PI) / 2));
}

/**
 * Fatias da forma do macho (z a partir do topo da base): o corpo (com o ângulo de saída ou em
 * cúpula) e, se houver, o relevo das cores por cima. Cada fatia guarda `zm` (altura média).
 */
function fatiasForma(sil, relevoBruto, g, final) {
  const rIn = g.perfil === 'cupula' ? raioInscrito(sil) : 0;
  const NS = final ? (g.perfil === 'cupula' ? 48 : 36) : (g.perfil === 'cupula' ? 14 : 10);
  const out = [];
  for (let i = 0; i < NS; i++) {
    // na cúpula as fatias ficam mais finas em cima (onde a superfície é mais deitada)
    const f = (k) => (g.perfil === 'cupula' ? Math.sin((k / NS) * (Math.PI / 2)) : k / NS);
    const z0 = f(i) * g.alturaMm, z1 = f(i + 1) * g.alturaMm, zm = (z0 + z1) / 2;
    const regiao = offset(sil, -recuoNaAltura(zm, g, rIn));
    if (regiao.length) out.push({ z0, z1, zm, regiao });
  }
  let relevo = [];
  if (g.relevoMm > 0 && relevoBruto.length && g.perfil !== 'cupula') {
    const topo = out.length ? out[out.length - 1].regiao : [];
    relevo = offset(offset(intersecao(relevoBruto, offset(topo, -0.6)), -0.3), 0.3);   // sem fiapos
    const NR = final ? 8 : 3;
    const tan = Math.tan((Math.max(g.draftGraus, 3) * Math.PI) / 180);
    for (let i = 0; i < NR && relevo.length; i++) {
      const z0 = g.alturaMm + (i / NR) * g.relevoMm, z1 = g.alturaMm + ((i + 1) / NR) * g.relevoMm, zm = (z0 + z1) / 2;
      const regiao = offset(relevo, -(zm - g.alturaMm) * tan);
      if (regiao.length) out.push({ z0, z1, zm, regiao });
    }
  }
  return { fatias: out, alturaTotal: out.length ? out[out.length - 1].z1 : g.alturaMm, temRelevo: relevo.length > 0, rIn };
}

/** Pontos ao longo do contorno de `paths`, de `passo` em `passo` mm. */
function pontosNoContorno(paths, passo) {
  const out = [];
  for (const q of paths) {
    let resto = 0;
    for (let k = 0; k < q.length; k++) {
      const A = q[k], B = q[(k + 1) % q.length];
      const L = Math.hypot(B.X - A.X, B.Y - A.Y) / ESC;
      let t = resto;
      while (t < L) { out.push([(A.X + (B.X - A.X) * (t / L)) / ESC, (A.Y + (B.Y - A.Y) * (t / L)) / ESC]); t += passo; }
      resto = t - L;
    }
  }
  return out;
}

// ── Peças ───────────────────────────────────────────────────────────────────

const PINO_D = 5, PINO_FOLGA = 0.6, PINO_MARGEM = 7;

/**
 * Macho + fêmea para uma silhueta. `extras`: regiões que têm de caber na base (lingueta do
 * enfeite); `bolsas`: círculos [x, y, r] (coords do macho) a furar na fêmea (reforço da rosca).
 */
function moldes(sil, relevo, g, final, { extras = [], bolsas = [], bolsasReg = [], yCorte = null } = {}) {
  const forma = fatiasForma(sil, relevo, g, final);
  const Hf = forma.alturaTotal;
  const margem2d = uniao(offset(sil, g.contornoMm, 0.2), extras);
  const bb = bbox(margem2d);
  const m = g.pinos ? PINO_MARGEM + PINO_D : 2;
  // base retangular SIMÉTRICA (para o espelho da fêmea coincidir com o macho)
  const hx = Math.max(Math.abs(bb.minX), Math.abs(bb.maxX)) + m, hy = Math.max(Math.abs(bb.minY), Math.abs(bb.maxY)) + m;
  // yCorte: a base acaba logo abaixo da forma (enfeite com dobradiça — a tira e a outra folha
  // saem pelo lado de baixo do molde, sem ficarem debaixo da fêmea)
  const yBase = yCorte ?? -hy;
  const base = retangulo(-hx, yBase, hx, hy);
  const pinos = g.pinos ? [[-1, yBase + PINO_MARGEM], [1, yBase + PINO_MARGEM], [1, hy - PINO_MARGEM], [-1, hy - PINO_MARGEM]].map(([sx, y]) => [sx * (hx - PINO_MARGEM), y]) : [];
  const alturaPino = g.espChapaMm + 3;

  // Macho
  const macho = [{ z0: 0, z1: g.espBaseMm, regiao: base }];
  for (const f of forma.fatias) macho.push({ z0: g.espBaseMm + f.z0, z1: g.espBaseMm + f.z1, regiao: f.regiao });
  if (pinos.length) macho.push({ z0: g.espBaseMm, z1: g.espBaseMm + alturaPino, regiao: uniao(pinos.map(([x, y]) => circulo(x, y, PINO_D / 2, 32))) });

  // Fêmea (coordenadas da fêmea = macho espelhado em x; z invertido na forma)
  const furos = uniao([
    ...pinos.map(([x, y]) => circulo(-x, y, (PINO_D + PINO_FOLGA) / 2, 32)),
    ...bolsas.map(([x, y, r]) => circulo(-x, y, r, 32)),
    ...espelhoX(bolsasReg),
  ]);
  const femea = [{ z0: 0, z1: g.espBaseMm, regiao: diferenca(base, furos) }];
  for (const f of forma.fatias) {
    const cavidade = espelhoX(offset(f.regiao, g.espChapaMm));
    femea.push({ z0: g.espBaseMm + (Hf - f.z1), z1: g.espBaseMm + (Hf - f.z0), regiao: diferenca(diferenca(base, cavidade), furos) });
  }
  return { macho, femea, forma, base, hx, hy, Hf, alturaPino };
}

/** Moldura em 2 peças (baixo com pinos, cima com furos) que prende a folha comprada. */
function molduras(hx, hy, g) {
  const gap = 3;
  const wx = hx + gap, wy = hy + gap, ox = wx + g.molduraLargMm, oy = wy + g.molduraLargMm;
  const aro = diferenca(retangulo(-ox, -oy, ox, oy), retangulo(-wx, -wy, wx, wy));
  const mx = (wx + ox) / 2, my = (wy + oy) / 2;
  const pts = [[-mx, -my], [mx, -my], [mx, my], [-mx, my], [0, -my], [0, my]];
  const d = Math.min(5, g.molduraLargMm * 0.35);
  const baixo = [{ z0: 0, z1: g.molduraEspMm, regiao: aro },
    { z0: g.molduraEspMm, z1: g.molduraEspMm + g.espChapaMm + g.molduraEspMm * 0.7, regiao: uniao(pts.map(([x, y]) => circulo(x, y, d / 2, 28))) }];
  const cima = [{ z0: 0, z1: g.molduraEspMm, regiao: diferenca(aro, uniao(pts.map(([x, y]) => circulo(x, y, (d + 0.6) / 2, 28)))) }];
  return { baixo, cima, janela: [wx, wy] };
}

/** Peça formada (pré-visualização): casca com a espessura da folha por cima do macho. */
function pecaFormada(sil, forma, g, alargar = 0) {
  const out = [{ z0: -g.espChapaMm, z1: 0, regiao: diferenca(offset(sil, g.contornoMm * 0.7 + alargar), offset(sil, g.espChapaMm)) }];
  const fs = forma.fatias;
  for (let i = 0; i < fs.length; i++) {
    const f = fs[i];
    const casca = diferenca(offset(f.regiao, g.espChapaMm), f.regiao);
    if (casca.length) out.push({ z0: f.z0, z1: f.z1, regiao: casca });
    // o "teto" de cada degrau: o que a fatia seguinte já não cobre
    const seg = fs[i + 1]?.regiao ?? [];
    const teto = diferenca(offset(f.regiao, g.espChapaMm), seg.length ? offset(seg, g.espChapaMm) : []);
    if (teto.length) out.push({ z0: f.z1, z1: f.z1 + g.espChapaMm, regiao: diferenca(teto, seg) });
  }
  return out;
}

// ── Enfeite: folha em rede, lingueta com rosca e parafuso com argola ─────────

/** Raio do perfil da rosca (trapezoidal) no ângulo a, à altura z. */
function raioRosca(a, z, rMaior, R = ROSCA) {
  let u = (a / TAU - z / R.passo) % 1;
  if (u < 0) u += 1;
  // crista [0, .15], flanco ↓ [.15, .5], raiz [.5, .65], flanco ↑ [.65, 1]
  const s = u < 0.15 ? 0 : u < 0.5 ? (u - 0.15) / 0.35 : u < 0.65 ? 1 : 1 - (u - 0.65) / 0.35;
  return rMaior - R.prof * s;
}
function seccaoRosca(cx, cy, z, rMaior, R = ROSCA) {
  const q = [];
  for (let i = 0; i < R.seg; i++) {
    const a = (i / R.seg) * TAU, r = raioRosca(a, z, rMaior, R);
    q.push(P(cx + r * Math.cos(a), cy + r * Math.sin(a)));
  }
  return q;
}
/** Fatias de um furo roscado (para subtrair) entre z0 e z1. */
function fatiasFuroRosca(cx, cy, z0, z1, final, R = ROSCA) {
  const dz = final ? 0.2 : 0.6;
  const n = Math.max(1, Math.ceil((z1 - z0) / dz));
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = z0 + ((z1 - z0) * i) / n, b = z0 + ((z1 - z0) * (i + 1)) / n;
    out.push({ z0: a, z1: b, furo: [seccaoRosca(cx, cy, (a + b) / 2, R.dMaior / 2 + R.folga, R)] });
  }
  return out;
}

/** Hexágonos da malha (furos da rede) dentro de `zona`. */
function malhaHex(zona, g) {
  const c = g.celulaMm, h = g.hasteMm;
  const rHex = (c - h) / Math.sqrt(3);          // raio do furo (entre vértices)
  if (rHex < 0.6) return [];
  const { minX, minY, maxX, maxY } = bbox(zona);
  const dy = (c * Math.sqrt(3)) / 2;
  const furos = [];
  for (let j = 0, y = minY - c; y <= maxY + c; j++, y += dy) {
    for (let x = minX - c + (j % 2 ? c / 2 : 0); x <= maxX + c; x += c) {
      const hex = [];
      for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * TAU) / 6; hex.push(P(x + rHex * Math.cos(a), y + rHex * Math.sin(a))); }
      furos.push(hex);
    }
  }
  // só a parte dos furos dentro da zona, e sem lascas (deixam hastes partidas)
  const dentro = intersecao(uniao(furos), zona);
  return dentro.filter(q => Math.abs(C.Clipper.Area(q)) > 0.6 * rHex * rHex * ESC * ESC);
}

/**
 * Lingueta da folha (onde fica a rosca/furo da união): região + centro do reforço.
 * `lado` 'cima' (com o parafuso de argola, para pendurar) ou 'baixo' (2.ª união).
 */
function lingueta(sil, g, lado = 'cima') {
  const cima = lado === 'cima';
  const bb = bbox(sil);
  const yExt = cima ? bb.maxY : bb.minY;
  const rBoss = ROSCA.dMaior / 2 + 2.6;
  // pontos a menos de 0,5 mm do extremo (topo ou fundo)
  const pts = [];
  for (const q of sil) for (const p of q) if (cima ? p.Y / ESC >= yExt - 0.5 : p.Y / ESC <= yExt + 0.5) pts.push(p.X / ESC);
  let xt = pts.length ? pts.reduce((a, b) => a + b, 0) / pts.length : 0;
  const dentro = (x, y) => sil.some(poly => C.Clipper.PointInPolygon(P(x, y), poly) !== 0);
  if (!cima && pts.length && Math.max(...pts) - Math.min(...pts) > 2 * rBoss && !dentro(xt, yExt + 1)) {
    // fundo com várias pontas (pernas da estrela…) e um vão no meio: a ponta mais perto do centro
    // (num fundo direito — quadrado, presente… — fica ao meio)
    const x0 = [...pts].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)[0];
    const perto = pts.filter(x => Math.abs(x - x0) <= rBoss);
    xt = perto.reduce((a, b) => a + b, 0) / perto.length;
  }
  const s = cima ? 1 : -1;
  const cy = yExt + s * (g.abaMm + rBoss + 0.5);
  const regiao = uniao([retangulo(xt - rBoss, Math.min(yExt - s * 2, cy), xt + rBoss, Math.max(yExt - s * 2, cy))[0], circulo(xt, cy, rBoss, 48)]);
  return { regiao, cx: xt, cy, rBoss, lado };
}
/** A mesma lingueta vista na metade B (espelho em x). */
const espelharLig = (l) => ({ ...l, regiao: espelhoX(l.regiao), cx: -l.cx });

// ── Gargalo roscado (meio em cada metade) e tampa com argola ────────────────

/**
 * Gargalo no topo da forma, eixo vertical (y) no plano onde as metades encostam.
 * Referencial "da junta": x/y da metade A, z = 0 no plano da junta (= mesa da folha A), +z para
 * fora da metade A. A folha B, no seu próprio referencial, é (x, y, z) → (−x, y, −z).
 */
function gargalo(sil, g) {
  const RG = ROSCA_GARGALO;
  const { maxY } = bbox(sil);
  let sx = 0, n = 0;
  for (const q of sil) for (const p of q) if (p.Y / ESC >= maxY - 0.5) { sx += p.X / ESC; n++; }
  const cx = n ? sx / n : 0;
  const rM = RG.dMaior / 2 - 0.1;                       // raio exterior da rosca macho
  const yA = maxY + g.abaMm;                            // fim do contorno liso
  const y0 = yA - Math.min(3, g.abaMm * 0.6);           // o gargalo começa dentro do contorno liso
  const yTampa = yA + 0.5;                              // boca da tampa quando apertada
  const y1 = yTampa + g.gargaloMm - 0.6;                // ponta do gargalo (fica aquém do fundo da tampa)
  // ponte lisa entre a forma e o gargalo (pontas, decotes…)
  const regiao = retangulo(cx - rM, maxY - 2, cx + rM, y0 + 0.5);
  const pegada = retangulo(cx - rM - 0.1, y0, cx + rM + 0.1, y1);   // projeção do gargalo na mesa
  return { cx, rM, yA, y0, y1, yTampa, regiao, pegada };
}

/**
 * Fatias do gargalo roscado entre zIni e zFim (referencial da junta). Ângulo da hélice medido como
 * na tampa (ver tampaArgola): eixo da tampa = +y, x_tampa = x − cx, y_tampa = −z.
 */
function fatiasGargalo(gg, zIni, zFim, final) {
  const RG = ROSCA_GARGALO;
  const dz = final ? 0.25 : 0.6, dy = final ? 0.12 : 0.4;
  const nz = Math.max(1, Math.ceil((zFim - zIni) / dz));
  const ny = Math.max(2, Math.ceil((gg.y1 - gg.y0) / dy));
  const raio = (th, y) => {
    const chanfro = Math.max(0, y - (gg.y1 - 0.8));
    return raioRosca(th, y - gg.yTampa, gg.rM - chanfro, RG);
  };
  const extensao = (zm, y, sgn) => {
    let rho = gg.rM;
    for (let k = 0; k < 5; k++) {
      const dx = Math.sqrt(Math.max(0, rho * rho - zm * zm));
      rho = raio(Math.atan2(-zm, sgn * dx), y);
    }
    return Math.sqrt(Math.max(0, rho * rho - zm * zm));
  };
  const out = [];
  for (let i = 0; i < nz; i++) {
    const z0 = zIni + ((zFim - zIni) * i) / nz, z1 = zIni + ((zFim - zIni) * (i + 1)) / nz, zm = (z0 + z1) / 2;
    const dir = [], esq = [];
    for (let j = 0; j <= ny; j++) {
      const y = gg.y0 + ((gg.y1 - gg.y0) * j) / ny;
      dir.push(P(gg.cx + extensao(zm, y, 1), y));
      esq.push(P(gg.cx - extensao(zm, y, -1), y));
    }
    const regiao = uniao([[...dir, ...esq.reverse()]]);
    if (regiao.length && area(regiao) > 0.05) out.push({ z0, z1, regiao });
  }
  return out;
}

/** Meio gargalo de uma folha, no referencial dessa folha (A: tal e qual; B: espelhado). */
function meioGargalo(gg, ladoB, final) {
  if (!ladoB) return fatiasGargalo(gg, 0, gg.rM, final);
  return fatiasGargalo(gg, -gg.rM, 0, final).map(f => ({ z0: -f.z1, z1: -f.z0, regiao: espelhoX(f.regiao) }));
}

/**
 * Tampa com rosca fêmea e argola — junta as duas metades no gargalo e serve para pendurar.
 * Imprime-se de pé com a boca para baixo (a rosca interior não precisa de suportes; o teto faz
 * ponte) e a argola por cima, em pé. Referencial: boca em z = 0, eixo +z.
 */
function tampaArgola(g, final) {
  const RG = ROSCA_GARGALO;
  const rFuro = RG.dMaior / 2 + RG.folga;
  const rExt = rFuro + 2.6;
  const Lr = g.gargaloMm;                                   // fundo roscado
  const teto = 2.4;
  const out = [];
  const dz = final ? 0.2 : 0.6;
  const n = Math.max(1, Math.ceil(Lr / dz));
  for (let i = 0; i < n; i++) {
    const a = (Lr * i) / n, b = (Lr * (i + 1)) / n, zm = (a + b) / 2;
    const entrada = Math.max(0, 0.8 - zm);                  // boca chanfrada
    out.push({ z0: a, z1: b, regiao: diferenca([circulo(0, 0, rExt, 64)], [seccaoRosca(0, 0, zm, rFuro + entrada, RG)]) });
  }
  out.push({ z0: Lr, z1: Lr + teto, regiao: [circulo(0, 0, rExt, 64)] });
  // argola em pé, no plano x–z (o plano do enfeite)
  const Ro = 6.5, Ri = 3.5, esp = 3.6, zc = Lr + teto + Ro - 1.6, zTopo = zc + Ro;
  const na = final ? 40 : 14;
  for (let i = 0; i < na; i++) {
    const a = Lr + teto + ((zTopo - Lr - teto) * i) / na, b = Lr + teto + ((zTopo - Lr - teto) * (i + 1)) / na;
    const d = (a + b) / 2 - zc;
    if (Math.abs(d) >= Ro) continue;
    const xo = Math.sqrt(Ro * Ro - d * d);
    const regiao = Math.abs(d) < Ri
      ? [...retangulo(-xo, -esp / 2, -Math.sqrt(Ri * Ri - d * d), esp / 2), ...retangulo(Math.sqrt(Ri * Ri - d * d), -esp / 2, xo, esp / 2)]
      : retangulo(-xo, -esp / 2, xo, esp / 2);
    out.push({ z0: a, z1: b, regiao });
  }
  return { fatias: out, rExt, altura: zTopo };
}

/** Triângulos (x, y, z planos) transformados ponto a ponto. */
function transformarTris(tris, fn) {
  const out = new Array(tris.length);
  for (let i = 0; i < tris.length; i += 3) {
    const [x, y, z] = fn(tris[i], tris[i + 1], tris[i + 2]);
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
  }
  return out;
}

/**
 * Folha em rede de uma metade. `marca` (opcional): texto/SVG em mm — fica CHEIO no meio da rede
 * (com `bordaMarcaMm` de contorno), as células à volta são recortadas e as hastes ligam-se às
 * letras, por isso nada fica solto; dentro dos "olhos" das letras (O, A, …) continua a haver rede.
 */
function folhaEmRede(sil, g, ligs, comRosca, final, marca = [], gg = null, ladoB = false, dob = null) {
  // no referencial da folha B o gargalo e a dobradiça estão espelhados em x
  const ggF = gg && ladoB ? { ...gg, cx: -gg.cx, regiao: espelhoX(gg.regiao), pegada: espelhoX(gg.pegada) } : gg;
  const no = dob ? noDobradica(dob, ladoB) : null;
  const ponte = no ? no.patilha : [];
  const contorno = uniao(offset(sil, g.abaMm, 0.1), [...ligs.flatMap(l => l.regiao), ...(ggF ? ggF.regiao : []), ...ponte]);
  let furosRede = malhaHex(offset(sil, -g.hasteMm * 0.5), g);
  if (marca.length && furosRede.length) {
    const cheio = offset(marca, g.bordaMarcaMm, 0.05);
    const rHex = (g.celulaMm - g.hasteMm) / Math.sqrt(3);
    const minA = 0.06 * rHex * rHex * ESC * ESC;
    const bm = bbox(cheio);
    const novos = [];
    for (const h of furosRede) {
      const bh = bbox([h]);
      if (bh.maxX < bm.minX || bh.minX > bm.maxX || bh.maxY < bm.minY || bh.minY > bm.maxY) { novos.push(h); continue; }
      const partes = diferenca([h], cheio);
      // um bocado de letra (pinta do "i", acento…) que caia a meio de uma célula ficava solto:
      // nesse caso a célula fica cheia
      if (partes.some(q => C.Clipper.Area(q) < 0)) continue;
      // tira só restos minúsculos ou lascas finas (< 0,6 mm), que não imprimem bem
      for (const q of partes) if (C.Clipper.Area(q) > minA && offset([q], -0.3, 0.2).length) novos.push(q);
    }
    furosRede = novos;
  }
  const t = g.espChapaMm;
  const out = [];
  let corpo = diferenca(contorno, furosRede);
  if (ggF) {
    // meio gargalo roscado (ocupa também a espessura da folha na sua pegada)
    corpo = diferenca(corpo, ggF.pegada);
    out.push(...meioGargalo(gg, ladoB, final));
  }
  if (no) out.push(...fatiasNo(no, dob, t, final));
  if (!ligs.length) {
    out.push({ z0: 0, z1: t, regiao: corpo });
  } else if (comRosca) {
    // folha e reforços com furo roscado (fatias finas para seguir a hélice)
    const zonas = ligs.map(l => circulo(l.cx, l.cy, l.rBoss, 48));
    out.push({ z0: 0, z1: t, regiao: diferenca(corpo, zonas) });
    for (const l of ligs) {
      for (const f of fatiasFuroRosca(l.cx, l.cy, 0, t + g.bossMm, final)) {
        out.push({ z0: f.z0, z1: f.z1, regiao: diferenca([circulo(l.cx, l.cy, l.rBoss, 48)], f.furo) });
      }
    }
  } else {
    const furos = ligs.map(l => circulo(l.cx, l.cy, ROSCA.dMaior / 2 + 0.4, 48));
    out.push({ z0: 0, z1: t, regiao: diferenca(corpo, furos) });
    out.push({ z0: t, z1: t + g.bossMm, regiao: diferenca(ligs.map(l => circulo(l.cx, l.cy, l.rBoss, 48)), furos) });
  }
  return out;
}

/**
 * Parafuso que une as metades (de pé: cabeça deitada na mesa, haste roscada para cima).
 * O de cima tem argola (para pendurar), o de baixo só cabeça.
 */
function parafusoArgola(g, final, comArgola = true) {
  const R = ROSCA, rCab = R.dMaior / 2 + 2.6, hCab = 2.4;
  const argola = comArgola ? diferenca([circulo(0, rCab + 5, 7, 48)], [circulo(0, rCab + 5, 3.5, 32)]) : [];
  const out = [{ z0: 0, z1: hCab, regiao: uniao([circulo(0, 0, rCab, 48)], argola) }];
  // atravessa a folha B + reforço B + folha A + reforço A (fica 0,6 mm aquém do fim)
  const L = 2 * (g.espChapaMm + g.bossMm) - 0.6;
  const dz = final ? 0.2 : 0.6;
  const n = Math.ceil(L / dz);
  for (let i = 0; i < n; i++) {
    const a = (L * i) / n, b = (L * (i + 1)) / n, zm = (a + b) / 2;
    const chanfro = Math.max(0, zm - (L - 0.8));     // ponta chanfrada, entra melhor
    out.push({ z0: hCab + a, z1: hCab + b, regiao: [seccaoRosca(0, 0, zm, R.dMaior / 2 - 0.1 - chanfro, R)] });
  }
  return { fatias: out, comprimento: L, hCab };
}

const moverFatias = (fatias, dx, dy, dz) => fatias.map(f => ({
  z0: f.z0 + dz, z1: f.z1 + dz,
  regiao: f.regiao.map(q => q.map(p => ({ X: p.X + Math.round(dx * ESC), Y: p.Y + Math.round(dy * ESC) }))),
}));

// ── Dobradiça de encaixe (em baixo) ─────────────────────────────────────────
//
// Referencial da junta (como o gargalo): z = 0 no plano onde as metades encostam, +z para fora
// da A. Cada folha tem em baixo um NÓ — cilindro deitado ao longo de x, pousado na mesa (eixo a
// z = r no referencial da folha): o da A fica com o eixo em z = +r, o da B em z = −r — preso à
// folha por uma patilha só no MEIO do nó. A DOBRADIÇA é uma peça à parte com dois furos
// paralelos, um por nó:
//  • nas pontas, anéis fechados à volta dos nós (o nó não sai) com uma ranhura estreita por onde
//    a patilha passa ao encaixar — a da A só no anel da esquerda, a da B só no da direita;
//  • no meio, uma abertura larga dos dois lados: cada metade roda até ALFA (90°) sem forçar —
//    o enfeite abre por completo.
// Encaixar: a A entra pela esquerda e a B pela direita (patilhas alinhadas com as ranhuras, i.e.
// com as metades fechadas). Fechado com a tampa, nenhuma pode sair (teriam de ir para lados
// opostos); aberto, a patilha desalinha da ranhura e o anel segura-a.

const DOB = { r: 2.5, folga: 0.3, parede: 1.8, anel: 2.4, alfa: Math.PI / 2 };

function dobradica(sil, g) {
  const xh = lingueta(sil, g, 'baixo').cx;
  const aba = offset(sil, g.abaMm, 0.1);
  const col = intersecao(aba, retangulo(xh - 0.3, -1e4, xh + 0.3, 1e4));
  const yb = col.length ? bbox(col).minY : bbox(aba).minY;           // fundo do contorno liso, em xh
  const w = Math.max(14, Math.min(20, bbox(sil).w * 0.22));            // comprimento dos nós / peça
  const rb = DOB.r + DOB.folga, rExt = rb + DOB.parede;
  const yk = yb - rExt - 1.2;                                          // eixo dos nós
  return { xh, yb, yk, w, x0: xh - w / 2, x1: xh + w / 2, rb, rExt, entra: Math.min(3, g.abaMm * 0.6) };
}

/** Nó + patilha de uma folha, no referencial dessa folha (B: espelhado em x). */
function noDobradica(dob, ladoB) {
  const m = DOB.anel + DOB.folga + 0.4;                                // patilha fica entre os anéis
  let xn0 = dob.x0, xn1 = dob.x1, xp0 = dob.x0 + m, xp1 = dob.x1 - m;
  if (ladoB) [xn0, xn1, xp0, xp1] = [-xn1, -xn0, -xp1, -xp0];
  return { xn0, xn1, patilha: retangulo(xp0, dob.yk, xp1, dob.yb + dob.entra) };
}

/** Fatias do nó (cilindro deitado, eixo a z = r), sem sobrepor a patilha. */
function fatiasNo(no, dob, t, final) {
  const r = DOB.r;
  const dz = final ? 0.2 : 0.5;
  const n = Math.ceil((2 * r) / dz);
  const out = [];
  for (let i = 0; i < n; i++) {
    const z0 = (2 * r * i) / n, z1 = (2 * r * (i + 1)) / n, zm = (z0 + z1) / 2;
    const h = Math.sqrt(Math.max(0, r * r - (zm - r) ** 2));
    const regiao = retangulo(no.xn0, dob.yk - h, no.xn1, dob.yk + h);
    // abaixo de t a patilha já é folha: o nó só acrescenta o que fica fora dela
    if (z1 <= t + 1e-9) out.push({ z0, z1, regiao: diferenca(regiao, no.patilha) });
    else if (z0 < t) { out.push({ z0, z1: t, regiao: diferenca(regiao, no.patilha) }); out.push({ z0: t, z1, regiao }); }
    else out.push({ z0, z1, regiao });
  }
  return out;
}

/**
 * A peça da dobradiça. Secção no plano (u = y − eixo, v = z da junta), extrudida ao longo de x
 * (Z da impressão = x − início da peça). Imprime-se de pé, sem suportes.
 */
function pecaDobradica(dob, t) {
  const r = DOB.r, rb = dob.rb, rE = dob.rExt, f = DOB.folga;
  const circ = (cu, cv, rr) => circulo(cu, cv, rr, 64);
  const exterior = uniao([circ(0, r, rE), circ(0, -r, rE), retangulo(-rE, -r, rE, r)[0]]);
  const base = diferenca(exterior, [circ(0, r, rb), circ(0, -r, rb)]);
  // ranhuras dos anéis (patilha fechada: A em v ∈ [0, t], B em [−t, 0])
  const ranhuraA = retangulo(0, -f, rE + 1, t + f);
  const ranhuraB = retangulo(0, -t - f, rE + 1, f);
  // abertura do meio: varrimento das patilhas a rodar até ALFA (A para +v à volta de (0, r);
  // B para −v à volta de (0, −r))
  const varr = [];
  const N = 24, L = rE + 4;
  for (let k = 0; k <= N; k++) {
    const a = (DOB.alfa * k) / N, c = Math.cos(a), s = Math.sin(a);
    const rodar = (pts, cv, sg) => pts.map(([u, v]) => { const dv = v - cv; return P(u * c - sg * dv * s, cv + u * sg * s + dv * c); });
    varr.push(rodar([[-0.5, 0], [L, 0], [L, t], [-0.5, t]], r, 1));
    varr.push(rodar([[-0.5, -t], [L, -t], [L, 0], [-0.5, 0]], -r, -1));
  }
  const meio = diferenca(base, offset(uniao(varr), f));
  const comp = dob.w - 2 * f;
  const anel = DOB.anel;
  return {
    comp,
    fatias: [
      { z0: 0, z1: anel, regiao: diferenca(base, ranhuraA) },                 // anel esquerdo (entra a A)
      { z0: anel, z1: comp - anel, regiao: meio },                            // meio aberto
      { z0: comp - anel, z1: comp, regiao: diferenca(base, ranhuraB) },       // anel direito (entra a B)
    ],
  };
}

/**
 * Enfeite montado (vista "Enfeite"),/**
 * Enfeite montado (vista "Enfeite"), no referencial da metade A formada (aba em z ∈ [−t, 0],
 * cúpula para +z; a B é a mesma casca rodada, com a aba em [−2t, −t]): linguetas, reforços e
 * parafusos nos sítios certos — a casca formada não os tem.
 */
function montagemEnfeite(sil, g, ligsA, pb, gg = null, tampa = null, dob = null) {
  const t = g.espChapaMm, rFuro = ROSCA.dMaior / 2 + 0.4;
  const aba = offset(sil, g.abaMm);
  const A = [], B = [], parafusos = [];
  const extra = [];
  if (dob) {
    // patilhas + nós das duas metades (A tal e qual; B: x → −x, z → −z) e a peça da dobradiça
    const final = false;
    for (const ladoB of [false, true]) {
      const no = noDobradica(dob, ladoB);
      const fat = [{ z0: 0, z1: t, regiao: diferenca(no.patilha, ladoB ? espelhoX(aba) : aba) }, ...fatiasNo(no, dob, t, final)];
      const tr = fatiasParaTriangulos(fat);
      extra.push({ cor: ladoB ? COR.folhaB : COR.folha, tris: transformarTris(tr, ladoB ? (x, y, z) => [-x, y, -z - t] : (x, y, z) => [x, y, z - t]) });
    }
    const pd = pecaDobradica(dob, t);
    // peça: (X, Y, Z) da impressão = (u, v, ao longo de x) → (x, y, z) do enfeite
    extra.push({ cor: COR.parafuso, tris: transformarTris(fatiasParaTriangulos(pd.fatias), (X, Y, Z) => [dob.x0 + DOB.folga + Z, dob.yk + X, Y - t]) });
  }
  if (gg) {
    // ponte lisa + gargalo inteiro (as duas metades), plano da junta em z = −t
    const ponte = diferenca(gg.regiao, aba);
    A.push({ z0: -t, z1: 0, regiao: ponte });
    B.push({ z0: -2 * t, z1: -t, regiao: ponte });
    A.push(...moverFatias(fatiasGargalo(gg, 0, gg.rM, false), 0, 0, -t));
    B.push(...moverFatias(fatiasGargalo(gg, -gg.rM, 0, false), 0, 0, -t));
    // tampa: z_tampa → +y, x_tampa → x, y_tampa → −z
    if (tampa) extra.push({ cor: COR.parafuso, tris: transformarTris(fatiasParaTriangulos(tampa.fatias), (x, y, z) => [gg.cx + x, gg.yTampa + z, -y - t]) });
  }
  ligsA.forEach((l, i) => {
    const furo = [circulo(l.cx, l.cy, rFuro, 32)];
    const plano = diferenca(diferenca(l.regiao, aba), furo);
    const reforco = diferenca([circulo(l.cx, l.cy, l.rBoss, 48)], furo);
    A.push({ z0: -t, z1: 0, regiao: plano }, { z0: 0, z1: g.bossMm, regiao: reforco });
    B.push({ z0: -2 * t, z1: -t, regiao: plano }, { z0: -2 * t - g.bossMm, z1: -2 * t, regiao: reforco });
    const p = pb;
    if (p) parafusos.push(...moverFatias(p.fatias, l.cx, l.cy, -2 * t - g.bossMm - p.hCab));
  });
  return [
    { cor: COR.folha, tris: fatiasParaTriangulos(A) },
    { cor: COR.folhaB, tris: fatiasParaTriangulos(B) },
    { cor: COR.parafuso, tris: fatiasParaTriangulos(parafusos) },
    ...extra,
  ];
}

/** A forma é simétrica esquerda/direita? (as 2 metades do enfeite usam o mesmo molde) */
function simetrica(sil) {
  const xor = executar(C.ClipType.ctXor, sil, espelhoX(sil));
  return Math.abs(area(xor)) < 0.02 * Math.abs(area(sil));
}

// ── Entrada única ────────────────────────────────────────────────────────────

const COR = { macho: '#e9b96e', femea: '#6ea8e9', moldura: '#9e9e9e', folha: '#f472b6', folhaB: '#c084fc', parafuso: '#facc15', formada: '#bfe3ff' };

/**
 * Gera todas as peças. `vetor`: resultado de vetorizarImagem (ou null para forma pronta).
 * Devolve { g, pecas: [{ id, ficheiro, nome, cor, fatias, tris }], formada, info, avisos,
 * macho, femea, moldura } — macho/femea/moldura (triângulos) mantidos por compatibilidade.
 */
export function gerarTermoformagem(vetor, params, { final = true, modelo = null, marcas = null } = {}) {
  const g = termoGeometria(params, modelo);
  const { silhueta, relevo, origem } = fonteForma(vetor, g);
  const avisos = [];
  const pecas = [];
  const add = (id, ficheiro, nome, cor, fatias) => pecas.push({ id, ficheiro, nome, cor, fatias, tris: fatiasParaTriangulos(fatias) });
  const bbS = bbox(silhueta);
  let info = {};

  if (g.modelo === 'enfeite') {
    const sim = simetrica(silhueta);
    const silB = sim ? silhueta : espelhoX(silhueta);
    // em cima: meio gargalo roscado em cada folha + tampa com argola. Em baixo: dobradiça
    // flexível (as folhas imprimem-se unidas). A metade B é a A espelhada em x, para coincidir
    // quando as metades encostam costas com costas.
    const gg = gargalo(silhueta, g);
    const ggB = { ...gg, cx: -gg.cx, regiao: espelhoX(gg.regiao), pegada: espelhoX(gg.pegada) };
    const dob = g.dobradica ? dobradica(silhueta, g) : null;
    const ligsA = [], ligsB = [];
    // texto/SVG na rede de cada metade. `marcas`: { a: { glifo?, vetor? }, b: {…} } — quem chama
    // carrega a fonte (glifo) ou a imagem vetorizada (vetor) de cada metade
    const marcaA = marcaDaMetade(g.marcaA, marcas?.a, final);
    const marcaB = marcaDaMetade(g.marcaB, marcas?.b, final);
    // linguetas que o molde tem de aceitar (as duas metades, se partilham o molde)
    // a base do macho apoia a ponte e o gargalo; a fêmea tem um rasgo por onde o meio gargalo passa
    const doMolde = (ligs, ggs) => {
      const lista = [];
      for (const l of ligs) if (!lista.some(o => Math.hypot(o.cx - l.cx, o.cy - l.cy) < 0.5)) lista.push(l);
      return {
        extras: [...lista.map(l => offset(l.regiao, 2)).flat(), ...offset(uniao(ggs.flatMap(q => [...q.regiao, ...q.pegada])), 2)],
        bolsas: lista.map(l => [l.cx, l.cy, l.rBoss + 0.8]),
        bolsasReg: offset(uniao(ggs.flatMap(q => q.pegada)), 1.2),
        yCorte: dob ? dob.yb - 0.6 : null,
      };
    };
    const M = moldes(silhueta, [], g, final, doMolde(sim ? [...ligsA, ...ligsB] : ligsA, sim ? [gg, ggB] : [gg]));
    add('macho', 'macho.stl', 'Molde macho', COR.macho, M.macho);
    add('femea', 'femea.stl', 'Molde fêmea', COR.femea, M.femea);
    if (!sim) {
      // metade B tem de ser formada num molde espelhado (para encostar costas com costas)
      const MB = moldes(silB, [], g, final, doMolde(ligsB, [ggB]));
      add('macho_b', 'macho_B.stl', 'Molde macho (metade B)', COR.macho, MB.macho);
      add('femea_b', 'femea_B.stl', 'Molde fêmea (metade B)', COR.femea, MB.femea);
      avisos.push('A forma não é simétrica: a metade B tem moldes próprios (espelhados) — macho_B e femea_B.');
    }
    const nos = dob ? ', nó da dobradiça' : '';
    add('folha_a', 'folha_A.stl', `Folha em rede A (meio gargalo${nos})`, COR.folha, folhaEmRede(silhueta, g, ligsA, true, final, marcaA, gg, false, dob));
    add('folha_b', 'folha_B.stl', `Folha em rede B (meio gargalo${nos})`, COR.folhaB, folhaEmRede(silB, g, ligsB, false, final, marcaB, gg, true, dob));
    const tampa = tampaArgola(g, final);
    add('tampa', 'tampa_argola.stl', 'Tampa com rosca fêmea e argola (junta as metades)', COR.parafuso, tampa.fatias);
    if (dob) add('dobradica', 'dobradica.stl', 'Dobradiça (encaixa nos nós das duas metades)', COR.parafuso, pecaDobradica(dob, g.espChapaMm).fatias);
    const pb = null;
    for (const [lado, cfg, m, sil] of [['A', g.marcaA, marcaA, silhueta], ['B', g.marcaB, marcaB, silB]]) {
      if (!cfg || cfg.tipo === 'nenhum') continue;
      if (!m.length) { if (cfg.tipo === 'texto' && cfg.texto.trim()) avisos.push(`Metade ${lado}: a carregar a fonte do texto…`); continue; }
      const fora = area(diferenca(m, offset(sil, g.abaMm)));
      if (fora > 0.03 * Math.abs(area(m))) avisos.push(`Metade ${lado}: o ${cfg.tipo === 'texto' ? 'texto' : 'desenho'} sai fora da forma e fica cortado — diminui o tamanho ou centra-o.`);
      const bm = bbox(m);
      if (Math.min(bm.w, bm.h) < g.celulaMm * 2) avisos.push(`Metade ${lado}: o ${cfg.tipo === 'texto' ? 'texto' : 'desenho'} é pequeno para células de ${g.celulaMm} mm — aumenta-o ou diminui as células para se ler bem.`);
    }
    if (g.celulaMm < g.hasteMm * 3) avisos.push('Células da rede muito pequenas para a haste: a folha fica quase cheia.');
    if (M.forma.rIn < g.alturaMm * 0.6) avisos.push(`A cúpula é alta para a largura da forma (${g.alturaMm.toFixed(0)} mm de altura): a rede vai esticar muito — baixa a altura ou alarga a forma.`);
    info = { hx: M.hx, hy: M.hy, Hf: M.Hf, simetrica: sim, gargalo: { cx: gg.cx, y0: gg.y0, y1: gg.y1, d: ROSCA_GARGALO.dMaior }, dobradica: g.dobradica };
    pecas.formada = pecaFormada(silhueta, M.forma, g, g.abaMm - g.contornoMm * 0.7);
    pecas.montagem = montagemEnfeite(silhueta, g, ligsA, pb, gg, tampa, dob);
  } else {
    const M = moldes(silhueta, relevo, g, final);
    add('macho', 'macho.stl', 'Molde macho', COR.macho, M.macho);
    add('femea', 'femea.stl', 'Molde fêmea', COR.femea, M.femea);
    const mol = molduras(M.hx, M.hy, g);
    add('moldura_baixo', 'moldura_baixo.stl', 'Moldura de baixo (com pinos)', COR.moldura, mol.baixo);
    add('moldura_cima', 'moldura_cima.stl', 'Moldura de cima', COR.moldura, mol.cima);
    if (g.relevoMm > 0 && origem === 'imagem' && !M.forma.temRelevo) avisos.push('Relevo pedido, mas a imagem só tem uma cor (ou as cores ficam fora do topo da forma): aumenta o número de cores.');
    if (g.relevoMm > 0 && origem !== 'imagem') avisos.push('O relevo das cores só funciona com uma imagem carregada.');
    if (g.alturaMm > Math.min(bbS.w, bbS.h) * 0.6) avisos.push('Forma funda para o tamanho: a folha vai afinar muito nas paredes. Aumenta o ângulo de saída ou baixa a profundidade.');
    if (g.draftGraus < 2 && g.perfil === 'saida') avisos.push('Com menos de 2° de saída a peça formada agarra-se ao macho.');
    info = { hx: M.hx, hy: M.hy, Hf: M.Hf, janela: mol.janela, temRelevo: M.forma.temRelevo };
    pecas.formada = pecaFormada(silhueta, M.forma, g);
  }

  const formada = pecas.formada;
  const montagem = pecas.montagem ?? [];
  delete pecas.formada;
  delete pecas.montagem;
  const byId = Object.fromEntries(pecas.map(p => [p.id, p]));
  return {
    g, pecas, avisos, origem,
    formada: fatiasParaTriangulos(formada),
    montagem,                                   // enfeite: linguetas, reforços e parafusos montados
    info: { ...info, larguraForma: bbS.w, alturaForma: bbS.h },
    // compatibilidade (versão antiga)
    macho: byId.macho?.tris ?? [], femea: byId.femea?.tris ?? [],
    moldura: byId.moldura_baixo?.tris ?? byId.folha_a?.tris ?? [],
    larguraTotal: 2 * (info.hx ?? 0), profundMolde: g.espBaseMm + (info.Hf ?? g.alturaMm),
  };
}

export function guiaTermoformagem(g, res = null) {
  const fmt = (v) => Number(v).toFixed(1);
  const sep = '='.repeat(49);
  const forma = res?.origem === 'pronta' ? `forma pronta: ${FORMAS_TERMO[g.forma]?.nome ?? g.forma}` : 'a partir da tua imagem';
  const L = [];
  if (g.modelo === 'enfeite') {
    L.push(sep, '  ENFEITE TERMOFORMADO EM 2 METADES', sep, '');
    L.push(`  Forma           : ${forma}, largura ${fmt(g.larguraMm)} mm, cupula ${fmt(g.alturaMm)} mm`);
    L.push(`  Folha em rede   : ${fmt(g.espChapaMm)} mm, celulas ${fmt(g.celulaMm)} mm, hastes ${fmt(g.hasteMm)} mm`);
    L.push(`  Gargalo/tampa   : rosca M${ROSCA_GARGALO.dMaior} passo ${ROSCA_GARGALO.passo} mm, ${fmt(g.gargaloMm)} mm (folga ${fmt(ROSCA_GARGALO.folga)} mm)`);
    if (g.dobradica) L.push(`  Em baixo        : dobradica de encaixe (cada metade abre ate ${Math.round(DOB.alfa * 180 / Math.PI)} graus)`);
    for (const [lado, m] of [['A', g.marcaA], ['B', g.marcaB]]) {
      if (!m || m.tipo === 'nenhum') continue;
      const ascii = (t) => t.normalize('NFD').replace(/[^\x20-\x7e]/g, '');
      L.push(`  Metade ${lado}        : ${m.tipo === 'texto' ? `texto "${ascii(m.texto.replace(/\n/g, ' / '))}" (${m.fonte}, ${fmt(m.tamanhoMm)} mm)` : `desenho SVG, ${fmt(m.larguraMm)} mm`} cheio na rede`);
    }
    L.push('', sep, '', '  PECAS:');
    L.push('  1) macho.stl / femea.stl - moldes em PETG ou ASA, de pe, sem suportes.');
    if (res?.info && res.info.simetrica === false) L.push('     + macho_B.stl / femea_B.stl - moldes espelhados para a metade B.');
    L.push('  2) folha_A.stl e folha_B.stl - as duas metades, PLA, deitadas, sem');
    L.push('     suportes. Cada uma tem MEIO GARGALO roscado no topo (face plana na');
    L.push(`     mesa)${g.dobradica ? ' e, em baixo, o NO da dobradica (cilindro deitado)' : ''}.`);
    L.push('  3) tampa_argola.stl - rosca femea com argola. De pe, boca para BAIXO,');
    L.push('     argola para cima, PLA/PETG, camada 0,12-0,16 mm, sem suportes.');
    if (g.dobradica) L.push('  4) dobradica.stl - de pe, PETG ou PLA, sem suportes. Se partir,', '     imprime outra: encaixa e desencaixa.');
    L.push('', sep, '', '  FORMAR CADA METADE:');
    L.push('  * Pousa a folha no macho com o meio gargalo virado para CIMA, a rede');
    L.push('    por cima da cupula e o gargalo na base, encostado aos pinos.');
    L.push('  * Aquece a folha com o secador (ou soprador termico) ate amolecer.');
    L.push('  * Vira a femea e prensa-a por cima: os pinos dos cantos alinham e o');
    L.push('    meio gargalo passa pelo rasgo da femea. Segura 30 s.');
    if (g.dobradica) L.push('    O no da dobradica fica fora do molde (o molde acaba logo abaixo da forma).');
    L.push('  * Repete com a outra metade (no molde B, se existir).');
    L.push('', sep, '', '  UNIR AS METADES:');
    if (g.dobradica) {
      L.push('  * Dobradica: o anel com a ranhura de cima e a ESQUERDA (lado da A).');
      L.push('    Com a metade A deitada, enfia o no dela no furo de cima pela');
      L.push('    esquerda, com a patilha alinhada com a ranhura, ate ao meio.');
      L.push('  * Encosta a metade B costas com costas e enfia o no dela no furo de');
      L.push('    baixo pela DIREITA, da mesma maneira, ate os dois meios gargalos');
      L.push('    ficarem alinhados num gargalo inteiro.');
    } else {
      L.push('  * Encosta as metades pelo lado de dentro (costas com costas): os dois');
      L.push('    meios gargalos juntam-se num gargalo inteiro.');
    }
    L.push('  * Enrosca a tampa no gargalo ate ao fim: aperta as duas metades uma');
    L.push('    contra a outra. A argola fica para cima: e por ali que se pendura.');
    if (g.dobradica) L.push('  * Para abrir (por dentro uma luz, um papel...): desenrosca a tampa e as', '    metades abrem por cima ate ficarem abertas a direito, presas em baixo', '    pela dobradica. Para separar: fecha-as e desliza cada uma para o seu lado.');
    if (!g.dobradica) L.push('  * Opcional: ponto de cola no contorno liso.');
    L.push('  * Podes por dentro uma luz LED pequena, papel, pinhas, etc. antes de fechar.');
  } else {
    L.push(sep, '  TERMOFORMAGEM / PRENSAGEM MANUAL', sep, '');
    L.push(`  Forma           : ${forma}, largura ${fmt(g.larguraMm)} mm, profundidade ${fmt(g.alturaMm)} mm`);
    L.push(`  Perfil          : ${g.perfil === 'cupula' ? 'cupula (almofadado)' : `angulo de saida ${fmt(g.draftGraus)} graus, raio do topo ${fmt(g.raioTopoMm)} mm`}`);
    if (g.relevoMm > 0 && res?.info?.temRelevo) L.push(`  Relevo das cores: ${fmt(g.relevoMm)} mm por cima da forma`);
    L.push(`  Folha de plastico: ${fmt(g.espChapaMm)} mm (folga da cavidade da femea)`);
    L.push('', sep, '', '  PECAS:');
    L.push('  1) macho.stl  - molde positivo com pinos nos cantos. PETG ou ASA');
    L.push('     (resiste ao calor). De pe, sem suportes.');
    L.push('  2) femea.stl  - molde negativo (cavidade para cima), com furos para');
    L.push('     os pinos. PETG/ASA, de pe, sem suportes.');
    L.push('  3) moldura_baixo.stl + moldura_cima.stl - prendem a folha: os pinos da');
    L.push('     de baixo furam a borda da folha e entram na de cima. PLA/PETG.');
    L.push('', sep, '', '  MONTAGEM E USO:');
    L.push('  * Corta a folha do tamanho da moldura e prende-a entre as duas molduras.');
    L.push('  * Aquece a folha com o secador (ou soprador termico) ate amolecer');
    L.push('    (fica mole/brilhante)');
    L.push('    — NAO uses chama direta.');
    L.push('  * Desce a moldura com a folha por cima do macho (a janela da moldura');
    L.push('    passa a volta da base).');
    L.push('  * VIRA a femea (cavidade para baixo) e prensa-a por cima: os pinos do');
    L.push('    macho furam a folha nos cantos e entram nos furos da femea, que fica');
    L.push('    sempre alinhada. Pressao firme 20-30 s, ate arrefecer.');
    L.push('  * Recorta o excesso de plastico a volta da peca formada.');
  }
  L.push('', '  NOTA: confirma a folga da femea com a tua folha real antes de produzir', '  em serie (a folha encolhe um pouco ao arrefecer).', '', sep);
  return L.join('\r\n');
}
