// Marca "Made by PP3D" nas costas das peças (só para o admin, nos produtos com
// prod_designs.marca_pp3d.ativo = true).
//
// A marca (cubo do logótipo + "MADE BY / PP3D") fica embutida na face de baixo da peça — a que
// assenta na mesa — à face, com MARCA_PROF mm de fundo, numa parte própria do 3MF para sair
// noutra cor (AMS). Vê-se ao virar a peça, por isso vai espelhada.
//
// Como se aplica (routes/download.js):
//   - 3MF: app/ficheiros3d.js → tresMf() chama marcarPartes() quando há contexto (marcaCtx)
//   - STL: no fim, marcarFicheirosStl() troca cada STL por um 3MF com a peça + a marca
// Se a marca não couber numa zona plana da face de baixo, a peça fica como estava e o aviso
// vai para o LEIA-ME_marca.txt.
//
// Booleanas com manifold-3d (WASM, rápido e robusto); contornos com clipper-lib.
import fs from 'fs';
import path from 'path';
import { AsyncLocalStorage } from 'async_hooks';
import ClipperLib from 'clipper-lib';
import Module from 'manifold-3d';

const C = ClipperLib;
const ESC = 1000;
const DADOS = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'marcaPP3D.json'), 'utf8'));

export const MARCA_PROF = 0.6;      // mm de fundo (3 camadas de 0,2)
const MARGEM = 1.2;                 // mm livres à volta da marca, dentro da face de baixo
const ALTURAS = [7, 6.5, 6];      // mm — pequenina; abaixo de 6 mm o "MADE BY" já não sai legível com bico de 0,4
const TRACO_MIN = 0.5;              // mm — espaço mínimo entre as peças do cubo (o bico não faz menos)

export const marcaCtx = new AsyncLocalStorage();

let wasm = null;
async function manifold() {
  if (!wasm) { wasm = await Module(); wasm.setup(); }
  return wasm;
}

// ── 2D ──────────────────────────────────────────────────────────────────────
function executar(tipo, a, b = [], fill = C.PolyFillType.pftNonZero) {
  const c = new C.Clipper();
  if (a.length) c.AddPaths(a, C.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b, C.PolyType.ptClip, true);
  const out = new C.Paths();
  c.Execute(tipo, out, fill, fill);
  return out;
}
function offset(paths, mm) {
  if (!paths.length || Math.abs(mm) < 1e-4) return paths;
  const co = new C.ClipperOffset(2, 0.01 * ESC);
  co.AddPaths(paths, C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  const out = new C.Paths();
  co.Execute(out, mm * ESC);
  return out;
}
const paraPaths = (aneis, esc, dx, dy) => aneis.map(a => a.map(([x, y]) => ({ X: Math.round((dx + x * esc) * ESC), Y: Math.round((dy + y * esc) * ESC) })));

/** Contorno da marca com H mm de altura, canto inferior esquerdo em (0,0). */
function marca2d(H) {
  // cubo: as peças do logótipo têm frestas finas — abre-as até TRACO_MIN para o bico as fazer
  let cubo = executar(C.ClipType.ctUnion, paraPaths(DADOS.cubo, H, 0, 0), [], C.PolyFillType.pftEvenOdd);
  const e = Math.max(0, (TRACO_MIN - DADOS.gapCubo * H) / 2);
  cubo = offset(cubo, -e);
  // texto em duas linhas: "MADE BY" pequeno em cima, "PP3D" grande em baixo
  const c1 = 0.26 * H, c2 = 0.44 * H, entre = 0.12 * H;
  const y0 = (H - (c1 + entre + c2)) / 2;
  const xT = DADOS.cuboLargura * H + 0.12 * H;
  const pp = paraPaths(DADOS.pp3d, c2, xT, y0);
  const made = paraPaths(DADOS.made, c1, xT, y0 + c2 + entre);
  const texto = executar(C.ClipType.ctUnion, [...pp, ...made]);
  const w = xT + Math.max(DADOS.pp3dLargura * c2, DADOS.madeLargura * c1);
  return { paths: [...cubo, ...texto], w, h: H };
}

// ── malhas ──────────────────────────────────────────────────────────────────
function paraManifold(w, tri) {
  const mapa = new Map(); const vp = []; const tv = [];
  for (let i = 0; i < tri.length; i += 3) {
    const k = `${tri[i].toFixed(4)},${tri[i + 1].toFixed(4)},${tri[i + 2].toFixed(4)}`;
    let id = mapa.get(k);
    if (id === undefined) { id = vp.length / 3; vp.push(tri[i], tri[i + 1], tri[i + 2]); mapa.set(k, id); }
    tv.push(id);
  }
  const t2 = [];
  for (let i = 0; i < tv.length; i += 3) if (tv[i] !== tv[i + 1] && tv[i + 1] !== tv[i + 2] && tv[i] !== tv[i + 2]) t2.push(tv[i], tv[i + 1], tv[i + 2]);
  const mesh = new w.Mesh({ numProp: 3, vertProperties: new Float32Array(vp), triVerts: new Uint32Array(t2) });
  mesh.merge();
  return new w.Manifold(mesh);
}
function paraTri(m) {
  const mesh = m.getMesh(); const v = mesh.vertProperties, t = mesh.triVerts, np = mesh.numProp;
  const out = new Array(t.length * 3);
  for (let i = 0; i < t.length; i++) { out[i * 3] = v[t[i] * np]; out[i * 3 + 1] = v[t[i] * np + 1]; out[i * 3 + 2] = v[t[i] * np + 2]; }
  return out;
}

/**
 * Procura onde a marca (w × h + margens) cabe dentro da face de baixo. Devolve o lugar mais perto
 * do alvo: alvo = null → o meio da face; alvo = {x, y} de −1 a 1 → x: −1 esquerda … 1 direita,
 * y: −1 baixo … 1 cima (em coordenadas da peça).
 */
function procurarLugar(polys, bw, bh, alvo = null) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of polys) for (const [x, y] of p) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  if (maxX - minX < bw || maxY - minY < bh) return null;
  const res = Math.max(0.2, Math.max(maxX - minX, maxY - minY) / 600);
  const nx = Math.ceil((maxX - minX) / res) + 1, ny = Math.ceil((maxY - minY) / res) + 1;
  // grelha: 1 onde está dentro (par-ímpar, pelo centro da célula)
  const g = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const y = minY + (j + 0.5) * res;
    const xs = [];
    for (const p of polys) for (let i = 0; i < p.length; i++) {
      const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
      if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil((xs[k] - minX) / res - 0.5)), b = Math.min(nx - 1, Math.floor((xs[k + 1] - minX) / res - 0.5));
      for (let i = a; i <= b; i++) g[j * nx + i] = 1;
    }
  }
  // tabela de somas para testar retângulos cheios
  const S = new Float64Array((nx + 1) * (ny + 1));
  let area = 0, sx = 0, sy = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = g[j * nx + i];
    if (v) { area++; sx += i; sy += j; }
    S[(j + 1) * (nx + 1) + i + 1] = v + S[j * (nx + 1) + i + 1] + S[(j + 1) * (nx + 1) + i] - S[j * (nx + 1) + i];
  }
  if (!area) return null;
  let ci = sx / area, cj = sy / area;
  if (alvo) { ci = (nx - 1) / 2 * (1 + alvo.x); cj = (ny - 1) / 2 * (1 + alvo.y); }
  const rw = Math.ceil(bw / res), rh = Math.ceil(bh / res);
  let melhor = null, dMelhor = Infinity;
  for (let j = 0; j + rh <= ny; j++) for (let i = 0; i + rw <= nx; i++) {
    const s = S[(j + rh) * (nx + 1) + i + rw] - S[j * (nx + 1) + i + rw] - S[(j + rh) * (nx + 1) + i] + S[j * (nx + 1) + i];
    if (s < rw * rh) continue;
    const d = (i + rw / 2 - ci) ** 2 + (j + rh / 2 - cj) ** 2;
    if (d < dMelhor) { dMelhor = d; melhor = { x: minX + (i + rw / 2) * res, y: minY + (j + rh / 2) * res }; }
  }
  return melhor;
}

/**
 * Embute a marca na face de baixo do conjunto de partes (as de um 3MF, ou uma só peça).
 * @param {{nome:string, cor:string, tri:number[]}[]} partes
 * @returns {Promise<{partes:any[], ok:boolean, aviso?:string}>}
 */
export async function marcarPartes(partes, { cor = '#159AE3', nome = 'peça', alvo = null } = {}) {
  // alvo vem como se vê as costas (a marca lê-se de trás): a esquerda/direita troca na peça
  const alvoPeca = alvo ? { x: -alvo.x, y: alvo.y } : null;
  const w = await manifold();
  let ms;
  try { ms = partes.map(p => paraManifold(w, p.tri)); }
  catch (e) { return { partes, ok: false, aviso: `${nome}: a malha não é fechada, a marca não foi aplicada.` }; }
  const todo = ms.length === 1 ? ms[0] : w.Manifold.union(ms);
  const bb = todo.boundingBox();
  const z0 = bb.min[2];
  if (bb.max[2] - z0 < MARCA_PROF + 0.4) return { partes, ok: false, aviso: `${nome}: peça demasiado fina para a marca.` };
  // face de baixo útil: o que é sólido logo acima da mesa E por cima do fundo da marca
  const fundo = todo.slice(z0 + 0.05).intersect(todo.slice(z0 + MARCA_PROF + 0.3));
  const polys = fundo.toPolygons();
  for (const H of ALTURAS) {
    const m = marca2d(H);
    for (const rodar of [false, true]) {
      const bw = (rodar ? m.h : m.w) + 2 * MARGEM, bh = (rodar ? m.w : m.h) + 2 * MARGEM;
      const lugar = procurarLugar(polys, bw, bh, alvoPeca);
      if (!lugar) continue;
      // marca centrada na origem, espelhada (lê-se com a peça virada ao contrário), rodada se preciso
      let cs = new w.CrossSection(m.paths.map(p => p.map(q => [q.X / ESC, q.Y / ESC])), 'NonZero')
        .translate([-m.w / 2, -m.h / 2]).mirror([1, 0]);
      if (rodar) cs = cs.rotate(90);
      const solido = cs.translate([lugar.x, lugar.y]).extrude(MARCA_PROF + 0.02).translate([0, 0, z0 - 0.02]);
      const marca = solido.intersect(todo);
      const novas = partes.map((p, i) => {
        const r = ms[i].subtract(solido);
        return { ...p, tri: paraTri(r) };
      }).filter(p => p.tri.length);
      novas.push({ nome: 'Marca PP3D', cor, tri: paraTri(marca) });
      return { partes: novas, ok: true, info: `${nome}: marca de ${m.w.toFixed(0)} × ${H} mm${rodar ? ' (rodada)' : ''}.` };
    }
  }
  return { partes, ok: false, aviso: `${nome}: a face de baixo não tem uma zona plana com espaço para a marca (precisa de pelo menos ${(marca2d(ALTURAS.at(-1)).w + 2 * MARGEM).toFixed(0)} × ${(ALTURAS.at(-1) + 2 * MARGEM).toFixed(0)} mm).` };
}

/** marca_pos_x / marca_pos_y (−100 a 100, vistos de trás) → alvo para marcarPartes; 0,0 → null (meio). */
export function alvoMarca(params) {
  const n = (v) => Math.max(-100, Math.min(100, Number(v) || 0)) / 100;
  const x = n(params?.marca_pos_x), y = n(params?.marca_pos_y);
  return x || y ? { x, y } : null;
}

/** "tampa*, corpo*" → função que diz se um nome de ficheiro (sem extensão) leva a marca. */
export function filtroFicheiros(padrao) {
  const ps = String(padrao ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!ps.length) return () => true;
  const res = ps.map(p => new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i'));
  return (nome) => res.some(r => r.test(String(nome).replace(/\.[^.]+$/, '')));
}
