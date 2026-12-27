// Ficheiros dos geradores de app/bordadoContas.js (ponto cruz, contas com letras e candeeiro modular):
//   com AMS → 3MF com uma peça por cor + guia de cores; sem AMS → um STL por peça.
//   Base, topo e abajur do candeeiro vão sempre à parte (uma só cor, outro material).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import opentype from 'opentype.js';
import { gerarBordadoContas, partesNaMesa, arrumar, guiaBordadoContas, GERADOR_PONTO_CRUZ, GERADOR_CONTAS, GERADOR_CANDEEIRO } from './bordadoContas.js';
import { fonteTermo, glifoDeOpentype } from './termoformagem.js';
import { stlBinario, tresMf } from './ficheiros3d.js';
import { guiaCoresPdf } from './guiaCores.js';

const FONTS_DIR = process.env.FONTS_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
const cache = new Map();
function glifoDe(id) {
  const f = fonteTermo(id);
  if (!cache.has(f.ttf)) {
    const buf = fs.readFileSync(path.join(FONTS_DIR, f.ttf));
    cache.set(f.ttf, glifoDeOpentype(opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))));
  }
  return cache.get(f.ttf);
}

const junta = (partes) => { const t = []; for (const p of partes) for (let i = 0; i < p.tri.length; i++) t.push(p.tri[i]); return t; };

/** STL único para ver no browser (todas as peças no prato). */
export function stlBordado(gerador, params, { final = false } = {}) {
  const r = gerarBordadoContas(gerador, params, glifoDe(params?.fonte), { final });
  return stlBinario(junta(partesNaMesa(r)), 'pp3d');
}

/** Ficheiros do download: [{ name, buffer }]. */
export async function ficheirosBordado(gerador, params, { titulo = 'pp3d', nomeBase = 'pp3d' } = {}) {
  const r = gerarBordadoContas(gerador, params, glifoDe(params?.fonte), { final: true });
  const out = [];
  const stl = (nome, ids) => {
    const objs = r.objetos.filter((o) => ids(o.id));
    if (!objs.length) return;
    out.push({ name: `${nome}.stl`, buffer: stlBinario(junta(partesNaMesa({ objetos: arrumar(objs) })), nome) });
  };
  const soltas = ['base', 'topo', 'abajur'];
  if (r.semAms) {
    if (gerador === GERADOR_CONTAS) { stl('contas', (i) => i.startsWith('conta_')); stl('letras', (i) => i.startsWith('letra_')); }
    else if (gerador === GERADOR_CANDEEIRO) {
      const nome = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').toLowerCase();
      for (const o of r.objetos.filter((q) => q.id.startsWith('peca_'))) stl(`${o.id}_${nome(o.tipo)}`, (i) => i === o.id);
      stl('letras', (i) => i.startsWith('letra_'));
    }
    else for (const o of [...r.objetos]) stl(o.id, (i) => i === o.id);
  } else {
    const partes = partesNaMesa({ objetos: arrumar(r.objetos.filter((o) => gerador === GERADOR_PONTO_CRUZ || !soltas.includes(o.id))) });
    out.push({ name: `${nomeBase}.3mf`, buffer: await tresMf(partes, nomeBase) });
    out.push({ name: 'Como_atribuir_as_cores.pdf', buffer: await guiaCoresPdf({ titulo, partes }) });
  }
  if (gerador !== GERADOR_PONTO_CRUZ) for (const n of soltas) stl(n, (i) => i === n);
  out.push({ name: 'LEIA-ME.txt', buffer: Buffer.from(guiaBordadoContas(gerador, params ?? {}, r), 'utf8') });
  return out;
}
