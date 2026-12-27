// Ficheiros dos geradores de app/bordadoContas.js (ponto cruz, contas com letras e candeeiro modular):
//   com AMS → 3MF com uma peça por cor + guia de cores; sem AMS → um STL por peça.
//   Base, topo e abajur do candeeiro vão sempre à parte (uma só cor, outro material).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import opentype from 'opentype.js';
import { gerarBordadoContas, pedacosParte, arrumar, guiaBordadoContas, GERADOR_PONTO_CRUZ, GERADOR_CONTAS, GERADOR_CANDEEIRO } from './bordadoContas.js';
import { fonteTermo, glifoDeOpentype } from './termoformagem.js';
import { stlBinario, tresMf } from './ficheiros3d.js';
import { guiaCoresPdf } from './guiaCores.js';

const FONTS_DIR = process.env.FONTS_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
const cache = new Map();
export function glifoDe(id) {
  const f = fonteTermo(id);
  if (!cache.has(f.ttf)) {
    const buf = fs.readFileSync(path.join(FONTS_DIR, f.ttf));
    cache.set(f.ttf, glifoDeOpentype(opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))));
  }
  return cache.get(f.ttf);
}

/** STL único para ver no browser (todas as peças no prato). */
export function stlBordado(gerador, params, { final = false } = {}) {
  const r = gerarBordadoContas(gerador, params, glifoDe(params?.fonte), { final });
  return stlBinario(juntaLeve(partesLeves(r.objetos)), 'pp3d');
}

/** Lista de números que cresce em Float32Array (um array normal gasta o dobro ou mais). */
class Lista {
  constructor() { this.a = new Float32Array(1 << 16); this.n = 0; }
  junta(b, dx, dy) {
    if (this.n + b.length > this.a.length) { const v = this.a; this.a = new Float32Array(Math.max(Math.ceil(v.length * 1.5), this.n + b.length)); this.a.set(v.subarray(0, this.n)); }
    for (let i = 0; i < b.length; i += 3) { this.a[this.n++] = b[i] + dx; this.a[this.n++] = b[i + 1] + dy; this.a[this.n++] = b[i + 2]; }
  }
  get tri() { return this.a.subarray(0, this.n); }
}
/** Como partesNaMesa, mas liberta a geometria de cada objeto depois de a usar. */
function partesLeves(objetos) {
  const m = new Map();
  for (const o of arrumar(objetos)) for (const pt of o.partes) {
    const k = `${pt.nome}|${pt.cor}`;
    if (!m.has(k)) m.set(k, { nome: pt.nome, cor: pt.cor, lista: new Lista() });
    pedacosParte(pt, (b) => m.get(k).lista.junta(b, o.mesa[0], o.mesa[1]));
    pt.fatias = pt.tri = null;
  }
  return [...m.values()].filter((x) => x.lista.n).map(({ nome, cor, lista }) => ({ nome, cor, tri: lista.tri }));
}
const juntaLeve = (partes) => { if (partes.length === 1) return partes[0].tri; const t = new Float32Array(partes.reduce((n, p) => n + p.tri.length, 0)); let i = 0; for (const p of partes) { t.set(p.tri, i); i += p.tri.length; } return t; };

/**
 * Ficheiros do download, um de cada vez ({ name, buffer }): quem chama grava-o no disco antes de pedir o
 * seguinte. O servidor tem pouca memória e um candeeiro inteiro não cabe lá de uma vez.
 */
export async function* ficheirosBordado(gerador, params, { titulo = 'pp3d', nomeBase = 'pp3d' } = {}) {
  const r = gerarBordadoContas(gerador, params, glifoDe(params?.fonte), { final: true });
  const guia = Buffer.from(guiaBordadoContas(gerador, params ?? {}, r), 'utf8');
  let resto = r.objetos;
  const tira = (ids) => { const s = resto.filter((o) => ids(o.id)); resto = resto.filter((o) => !ids(o.id)); return s; };
  const stl = (nome, ids) => { const objs = tira(ids); return objs.length ? [{ name: `${nome}.stl`, buffer: stlBinario(juntaLeve(partesLeves(objs)), nome) }] : []; };
  const soltas = ['base', 'topo', 'abajur'], ehSolta = (i) => gerador !== GERADOR_PONTO_CRUZ && soltas.includes(i);
  r.objetos = null;
  if (gerador !== GERADOR_PONTO_CRUZ) for (const n of [...soltas].reverse()) yield* stl(n, (i) => i === n);
  if (r.semAms) {
    if (gerador === GERADOR_CONTAS) { yield* stl('contas', (i) => i.startsWith('conta_')); yield* stl('letras', (i) => i.startsWith('letra_')); }
    else if (gerador === GERADOR_CANDEEIRO) {
      const nome = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').toLowerCase();
      for (const { id, tipo } of resto.filter((q) => q.id.startsWith('peca_'))) yield* stl(`${id}_${nome(tipo)}`, (i) => i === id);
      yield* stl('letras', (i) => i.startsWith('letra_'));
    }
    else for (const { id } of [...resto]) yield* stl(id, (i) => i === id);
  } else {
    const partes = partesLeves(tira((i) => !ehSolta(i)));
    yield { name: 'Como_atribuir_as_cores.pdf', buffer: await guiaCoresPdf({ titulo, partes }) };
    yield { name: `${nomeBase}.3mf`, buffer: await tresMf(partes, nomeBase) };
  }
  yield { name: 'LEIA-ME.txt', buffer: guia };
}
