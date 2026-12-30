/** Caixa de Sombra: imagem do cliente → silhueta → STL das seis peças (app/caixaSombra.js tem a geometria). */
import { lerFoto } from './quadroFicheiros.js';
import { construirSombra, guiaSombra, lerImagem, mascaraFundo, mascaraSombra, normalizarSombra, LADO_MAX } from './caixaSombra.js';
import { stlBinario } from './ficheiros3d.js';

function ler(img) {
  if (Math.max(img.bitmap.width, img.bitmap.height) > LADO_MAX) throw Object.assign(new Error('Imagem demasiado grande. Volta a carregá-la no editor.'), { status: 400 });
  return lerImagem({ data: img.bitmap.data, w: img.bitmap.width, h: img.bitmap.height });
}
export function ficheirosDaImagem(img, params, imgFundo = null) {
  const M = mascaraSombra(ler(img), params);
  if (!M) throw Object.assign(new Error('Não encontrei nenhuma silhueta na imagem. Ajusta o limiar.'), { status: 400 });
  const F = mascaraFundo(M, imgFundo && ler(imgFundo), params);
  if (!F && normalizarSombra(params).fundo !== 'Nenhum') throw Object.assign(new Error('Não encontrei nenhum desenho na imagem do fundo. Experimenta outra imagem.'), { status: 400 });
  const r = construirSombra(M, params, F);
  return [...r.parts.map((q) => ({ name: `${q.name.replace('-', '_')}.stl`, buffer: stlBinario(q.tris, q.name) })), { name: 'LEIA-ME.txt', buffer: Buffer.from(guiaSombra(r, params), 'utf8') }];
}
export const ficheirosSombra = async (caminho, params) => ficheirosDaImagem(await lerFoto(caminho), params, params.fundo === 'Outra' ? await lerFoto(params.fundo_path) : null);
