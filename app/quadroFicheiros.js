/** Quadro com a tua Foto: foto do cliente → contornos → ficheiros (app/quadroFoto.js tem a geometria). */
import Jimp from 'jimp';
import { createClient } from '@supabase/supabase-js';
import { retratoDaFoto, opcoesRetrato } from './retratoFoto.js';
import { construirQuadro, planoQuadro, guiaQuadro } from './quadroFoto.js';
import { fatiasParaTriangulos } from './vetorGeom.js';
import { stlBinario, tresMf } from './ficheiros3d.js';
import { guiaCoresPdf } from './guiaCores.js';
import { glifoDe } from './bordadoFicheiros.js';

const BUCKET = 'makers_pro_stl_prod', LADO_MAX = 1600;
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
// Mexer no zoom ou no detalhe pede sempre a mesma foto: guardam-se as últimas (reduzidas) e os últimos contornos.
const fotos = new Map(), retratos = new Map();
const guardar = (m, k, v, max) => { m.delete(k); m.set(k, v); if (m.size > max) m.delete(m.keys().next().value); return v; };

export async function lerFoto(caminho) {
  if (fotos.has(caminho)) return guardar(fotos, caminho, fotos.get(caminho), 4);
  const { data, error } = await supabase.storage.from(BUCKET).download(caminho);
  if (error || !data) throw Object.assign(new Error(`Erro ao descarregar a foto: ${error?.message ?? 'sem dados'}`), { status: 400 });
  let img;
  try { img = await Jimp.read(Buffer.from(await data.arrayBuffer())); }
  catch { throw Object.assign(new Error('Não consegui abrir a foto. Usa JPG ou PNG.'), { status: 400 }); }
  const m = Math.max(img.getWidth(), img.getHeight());
  if (m > LADO_MAX) img.scale(LADO_MAX / m);
  return guardar(fotos, caminho, img, 4);
}

/** Contornos do retrato para os parâmetros do quadro (a janela sai da forma, da moldura e do texto). */
export async function obterRetrato(caminho, params, janela = planoQuadro(params).janela) {
  const o = opcoesRetrato({ ...params, janela_l: janela.l, janela_a: janela.a });
  const k = `${caminho}|${JSON.stringify(o)}`;
  if (retratos.has(k)) return guardar(retratos, k, retratos.get(k), 16);
  return guardar(retratos, k, await retratoDaFoto(await lerFoto(caminho), o), 16);
}

export async function ficheirosDoRetrato(vetor, params, nomeBase) {
  const r = construirQuadro(vetor, params, glifoDe(params?.fonte));
  const guia = { name: 'LEIA-ME.txt', buffer: Buffer.from(guiaQuadro(r), 'utf8') };
  if (r.p.fundo === 'Padrão' && r.p.modo === 'ams') {
    const partes = r.pecas.map((q) => ({ nome: q.nome, cor: q.cor, tri: fatiasParaTriangulos(q.fatias) }));
    return [{ name: `${nomeBase}.3mf`, buffer: await tresMf(partes, nomeBase) }, { name: 'Como_atribuir_as_cores.pdf', buffer: await guiaCoresPdf({ titulo: 'Quadro com a tua foto', partes }) }, guia];
  }
  return [{ name: `${nomeBase}.stl`, buffer: stlBinario(fatiasParaTriangulos(r.pecas.flatMap((q) => q.fatias)), nomeBase) }, guia];
}
export const ficheirosQuadro = async (caminho, params, nomeBase = 'quadro_foto') => ficheirosDoRetrato(await obterRetrato(caminho, params), params, nomeBase);
