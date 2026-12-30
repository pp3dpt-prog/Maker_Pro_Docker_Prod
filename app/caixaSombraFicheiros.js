/** Caixa de Sombra: imagem do cliente → silhueta → STL das seis peças (app/caixaSombra.js tem a geometria). */
import { lerFoto } from './quadroFicheiros.js';
import { construirSombra, guiaSombra, lerImagem, mascaraSombra, LADO_MAX } from './caixaSombra.js';
import { stlBinario } from './ficheiros3d.js';

export function ficheirosDaImagem(img, params) {
  if (Math.max(img.bitmap.width, img.bitmap.height) > LADO_MAX) throw Object.assign(new Error('Imagem demasiado grande. Volta a carregá-la no editor.'), { status: 400 });
  const M = mascaraSombra(lerImagem({ data: img.bitmap.data, w: img.bitmap.width, h: img.bitmap.height }), params);
  if (!M) throw Object.assign(new Error('Não encontrei nenhuma silhueta na imagem. Ajusta o limiar.'), { status: 400 });
  const r = construirSombra(M, params);
  return [...r.parts.map((q) => ({ name: `${q.name.replace('-', '_')}.stl`, buffer: stlBinario(q.tris, q.name) })), { name: 'LEIA-ME.txt', buffer: Buffer.from(guiaSombra(r, params), 'utf8') }];
}
export const ficheirosSombra = async (caminho, params) => ficheirosDaImagem(await lerFoto(caminho), params);
