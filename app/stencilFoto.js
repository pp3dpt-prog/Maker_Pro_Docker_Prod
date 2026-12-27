/**
 * Stencil com a tua Foto (generation_schema.engine/gerador = "stencil-foto") — partilhado TAL E QUAL
 * entre o backend (app/stencilFoto.js) e o site (lib/stencilFoto.js).
 *
 * Placa fina com a foto recortada: a tinta passa pelos buracos. Tudo o que é placa tem de estar ligado:
 * o que fica no meio de um buraco (branco dos olhos, miolo das letras) ganha pontes até ao resto.
 * Com duas cores saem duas placas, com os mesmos furos de acerto.
 */
import C from 'clipper-lib';
import { uni, dif, inter, off, tracos, ret, elipse, bb, areaMm, exteriores, textoNaZona, contorno, num, de, passo, cor, P } from './quadroFoto.js';

export const ENGINE_STENCIL = 'stencil-foto';
export const USOS = ['Papel e parede', 'Tecido', 'Bolos e café'];
export const FORMAS_STENCIL = ['Retângulo', 'Arco', 'Oval', 'Coração'];
export const PINTAR = ['Sombras', 'Zonas claras'];
const ESC = 1000, PEGA = 14;
const ligado = (v, def) => (v === undefined || v === null || v === '' ? def : !(v === 0 || v === false || v === '0'));

export function normalizarStencil(p = {}) {
  return {
    uso: de(p.uso, USOS), forma: de(p.forma, FORMAS_STENCIL), pintar: de(p.pintar, PINTAR), cores: Number(p.cores) === 2 ? 2 : 1,
    largura: num(p.largura, 170, 80, 300), altura: num(p.altura, 170, 80, 300), margem: num(p.margem, 14, 10, 30),
    espessura: passo(num(p.espessura, 0.8, 0.4, 2)), ponte: num(p.ponte, 1.2, 0.8, 3), pega: ligado(p.pega, true),
    nome: String(p.nome ?? '').trim().slice(0, 30), data: String(p.data ?? '').trim().slice(0, 30), tamNome: num(p.tamanho_nome, 16, 10, 40),
    corPlaca: cor(p.cor_placa, '#1D4ED8'), corTinta: cor(p.cor_tinta, '#111111'), corMeio: cor(p.cor_meio, '#8A8F98'), corSuperficie: cor(p.cor_superficie, '#FFFFFF'),
  };
}

export function planoStencil(parametros) {
  const p = normalizarStencil(parametros), fora = contorno(p.forma, p.largura, p.altura), dentro = off(fora, -p.margem), b = bb(dentro);
  const hN = p.nome ? p.tamNome : 0, hD = p.data ? Math.max(8, p.tamNome * 0.55) : 0;
  const sobe = { Oval: 0.08, Coração: 0.16 }[p.forma] ?? 0, base = b.y0 + (hN || hD ? sobe * p.altura : 0);
  const y0 = hN || hD ? base + hN + hD + (hN && hD ? 4 : 0) + 5 : b.y0;
  // no coração, a cabeça tem de caber abaixo da reentrância, que a margem ainda faz descer mais
  const meio = p.forma === 'Coração' ? Math.max(...inter(dentro, [ret(-3, -p.altura, 3, p.altura)]).flat().filter((q) => Math.abs(q.X) < 500).map((q) => q.Y)) / ESC : 0;
  const ocupa = p.forma === 'Coração' ? Math.max(0.3, (meio - y0 - 3) / (b.y1 - y0)) : 0;
  return { p, fora, dentro, ocupa, texto: hN || hD ? { base, hN, hD } : null, janela: { x0: b.x0, x1: b.x1, y0, y1: b.y1, l: b.x1 - b.x0, a: b.y1 - y0 } };
}

/** Pontos do contorno de um pedaço, no máximo a 1 mm uns dos outros. */
function pontos(paths) {
  const s = [];
  for (const q of paths) for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length], n = Math.max(1, Math.ceil(Math.hypot(b.X - a.X, b.Y - a.Y) / ESC));
    for (let k = 0; k < n; k++) s.push([(a.X + ((b.X - a.X) * k) / n) / ESC, (a.Y + ((b.Y - a.Y) * k) / n) / ESC]);
  }
  return s;
}
function pedacos(paths) {
  const c = new C.Clipper(), t = new C.PolyTree();
  c.AddPaths(paths, C.PolyType.ptSubject, true);
  c.Execute(C.ClipType.ctUnion, t, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return C.JS.PolyTreeToExPolygons(t).map((e) => ({ aneis: [e.outer, ...e.holes], area: areaMm(e.outer) }));
}

/** Procura rápida do ponto mais próximo que não seja do próprio pedaço (grelha de 4 mm, em anéis). */
function vizinhos(ps) {
  const L = 4, g = new Map(), ch = (i, j) => i * 100003 + j;
  let max = 0;
  ps.forEach((q, n) => { for (const [x, y] of q.pts) { const i = Math.floor(x / L), j = Math.floor(y / L), k = ch(i, j); max = Math.max(max, Math.abs(i), Math.abs(j)); if (!g.has(k)) g.set(k, []); g.get(k).push([x, y, n]); } });
  return (x, y, n) => {
    const i = Math.floor(x / L), j = Math.floor(y / L); let d = Infinity, m = null;
    for (let r = 0; r <= 2 * max + 2; r++) {
      if (m && d <= ((r - 1) * L) ** 2) break;
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b += Math.abs(a) === r ? 1 : Math.max(1, 2 * r)) {
        const c = g.get(ch(i + a, j + b));
        if (c) for (const w of c) if (w[2] !== n) { const e = (w[0] - x) ** 2 + (w[1] - y) ** 2; if (e < d) { d = e; m = w; } }
      }
    }
    return { d, m };
  };
}

/** Liga todos os pedaços ao maior. Os minúsculos desaparecem (passam a buraco). */
function ligar(placa, larg, minimo) {
  let pontes = 0, tirados = 0;
  for (let v = 0; v < 8; v++) {
    let ps = pedacos(placa);
    if (v === 0) {
      const maior = ps.reduce((a, q) => (q.area > a.area ? q : a)), fora = ps.filter((q) => q !== maior && q.area < minimo(bb([q.aneis[0]])));
      if (fora.length) { tirados = fora.length; ps = ps.filter((q) => !fora.includes(q)); placa = ps.flatMap((q) => q.aneis); }
    }
    if (ps.length < 2) return { placa, pontes, tirados };
    const maior = ps.reduce((a, q) => (q.area > a.area ? q : a));
    for (const q of ps) q.pts = pontos(q.aneis);
    const novas = [], perto = vizinhos(ps);
    for (const [nq, q] of ps.entries()) {
      if (q === maior) continue;
      const c = bb([q.aneis[0]]), cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
      // melhor ligação em cada um de 12 sectores à volta do pedaço
      const melhor = Array(12).fill(null), ext = pontos([q.aneis[0]]), salto = Math.max(1, Math.floor(ext.length / 150));
      for (let i = 0; i < ext.length; i += salto) {
        const [ax, ay] = ext[i], { d, m } = perto(ax, ay, nq);
        const s = Math.floor(((Math.atan2(m[1] - cy, m[0] - cx) + Math.PI) / (2 * Math.PI)) * 11.999);
        if (!melhor[s] || d < melhor[s].d) melhor[s] = { d, a: [ax, ay], b: m, s };
      }
      const cand = melhor.filter(Boolean).sort((a, b) => a.d - b.d), usar = [cand[0]];
      // um pedaço grande preso só por um lado abana com a tinta: 2 ou 3 pontes, bem afastadas
      const querem = v ? 1 : q.area > 300 ? 3 : q.area > 12 ? 2 : 1, lim = Math.max(8, 4 * Math.sqrt(cand[0].d));
      for (const x of cand) if (usar.length < querem && Math.sqrt(x.d) <= lim && usar.every((u) => { const g = Math.abs(u.s - x.s); return Math.min(g, 12 - g) >= (querem === 3 ? 3 : 4); })) usar.push(x);
      for (const { a, b } of usar) {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, e = larg * 0.5;
        novas.push([[a[0] - ux * e, a[1] - uy * e], [b[0] + ux * e, b[1] + uy * e]]);
      }
    }
    pontes += novas.length;
    placa = uni([...placa, ...tracos(novas, larg)]);
  }
  const ps = pedacos(placa);
  return { placa: ps.reduce((a, q) => (q.area > a.area ? q : a)).aneis, pontes, tirados };
}

/**
 * @param vetor { w, h, aneis, meio? } — preto da foto e, com duas cores, também os meios-tons; ou null
 * @returns {{ p, placas:[{ id, nome, cor, fatias, pontes }], pinturas:[{ cor, regiao }], largura, altura, espessura, avisos, janela }}
 */
export function construirStencil(vetor, parametros, glifo = null) {
  const { p, fora, dentro, ocupa, janela: j, texto } = planoStencil(parametros), avisos = [];
  const cx = (j.x0 + j.x1) / 2, cy = (j.y0 + j.y1) / 2, jan = inter(dentro, [ret(j.x0 - 1, j.y0, j.x1 + 1, j.y1 + 1)]);
  const zona = (aneis) => {
    const s = Math.max(j.l / vetor.w, j.a / vetor.h);
    return inter(uni(aneis.map((a) => { const q = []; for (let i = 0; i < a.length; i += 2) q.push(P(cx + (a[i] - vetor.w / 2) * s, cy - (a[i + 1] - vetor.h / 2) * s)); return q; }), C.PolyFillType.pftEvenOdd), jan);
  };
  let escuro = vetor?.aneis?.length ? zona(vetor.aneis) : [], meio = vetor?.meio?.length && p.cores === 2 ? uni([...zona(vetor.meio), ...escuro]) : escuro;
  const claras = p.pintar === 'Zonas claras';
  // furos por placa, pela ordem em que se pinta: primeiro a cor que ocupa mais, por fim a que fica por cima
  const temFoto = escuro.length > 0;
  const ultimo = !temFoto ? [] : claras ? dif(jan, p.cores === 2 ? meio : escuro) : escuro;
  const primeiro = !temFoto || p.cores !== 2 ? null : claras ? dif(jan, escuro) : meio;
  let letras = [];
  if (texto) {
    const z = off(dentro, -1), yd = texto.base + 1 + texto.hD / 2, yn = texto.base + 1 + (texto.hD ? texto.hD + 4 : 0) + texto.hN / 2;
    const n = textoNaZona(p.nome, texto.hN, yn, z, glifo), d = textoNaZona(p.data, texto.hD, yd, z, glifo);
    letras = uni([...n.paths, ...d.paths]);
    if (glifo && ((p.nome && n.k * texto.hN < 8) || (p.data && d.k * texto.hD < 6))) avisos.push('O texto ficou pequeno demais para um stencil: encurta-o ou aumenta a placa.');
  }
  // pega para levantar a placa e três furos de acerto (três e não quatro: assim não há como a pôr ao contrário)
  const topoEm = (x) => Math.max(...inter(fora, [ret(x - 0.5, 0, x + 0.5, p.altura)]).flat().map((q) => q.Y)) / ESC;
  const px = p.forma === 'Coração' ? p.largura / 4 : 0, py = p.pega ? topoEm(px) : 0;
  const corpo = p.pega ? off(off(uni([...fora, ...inter(uni([elipse(px, py - 2, 16, 16, 96), ret(px - 16, py - 12, px + 16, py - 2)]), [ret(px - 20, py - 12, px + 20, py + PEGA)])]), 3), -3) : fora;
  const furos = p.pega ? [elipse(px, py + 5.5, 3.5, 3.5, 40)] : [];
  if (p.cores === 2) {
    const meioMargem = pontos(off(fora, -p.margem / 2));
    for (const [dx, dy] of [[-1, 1], [1, 1], [-1, -1]]) {
      const [x, y] = meioMargem.reduce((a, q) => (q[0] * dx * p.altura + q[1] * dy * p.largura > a[0] * dx * p.altura + a[1] * dy * p.largura ? q : a));
      furos.push(elipse(x, y, 1.5, 1.5, 32));
    }
  }
  const area = [], minimo = (c) => (texto && c.y1 < j.y0 ? 1 : 4);
  const fazer = (id, nome, tinta, buracos) => {
    // lingueta de placa com menos de 0,9 mm parte-se ao tirar da mesa; rasgo com menos de 0,6 mm não deixa passar tinta
    const foto = inter(off(off(off(off(buracos.foto, -0.3), 0.75), -0.9), 0.45), jan);
    const r = ligar(dif(corpo, uni([...foto, ...buracos.letras, ...furos])), p.ponte, minimo);
    const aberto = dif(uni([...jan, ...buracos.letras]), r.placa);
    area.push({ cor: tinta, regiao: aberto });
    return { id, nome, cor: p.corPlaca, pontes: r.pontes, fatias: [{ z0: 0, z1: p.espessura, regiao: r.placa }] };
  };
  const placas = [];
  if (primeiro) placas.push(fazer('meio', claras ? 'Placa 1 - cor intermédia' : 'Placa 1 - meios-tons', p.corMeio, { foto: primeiro, letras: [] }));
  placas.push(fazer('final', primeiro ? (claras ? 'Placa 2 - zonas claras' : 'Placa 2 - sombras') : 'Stencil', p.corTinta, { foto: ultimo, letras }));
  if (vetor && !temFoto) avisos.push('A foto ficou sem zonas escuras. Aumenta a quantidade de preto.');
  else if (vetor?.preto > 0.6 && !claras) avisos.push('A placa está quase toda aberta e fica frágil. Baixa a quantidade de preto ou apaga o fundo.');
  if (temFoto && !vetor.semFundo) avisos.push('A foto ainda tem o fundo. Com o fundo apagado, a pessoa destaca-se muito mais.');
  if (temFoto && (ocupa || 0.9) * j.a < 50) avisos.push(`A pessoa fica com menos de 5 cm e perde detalhe. Aumenta a placa${texto ? ' ou tira o texto' : ''}.`);
  if (placas.some((q) => q.pontes > 45)) avisos.push('A placa precisa de muitas pontes, que se notam na pintura. Com menos detalhe fica mais limpa.');
  const b = bb(corpo);
  return { p, placas, pinturas: area, fora, largura: b.x1 - b.x0, altura: b.y1 - b.y0, espessura: p.espessura, pontes: placas.reduce((s, q) => s + q.pontes, 0), avisos, janela: j };
}

export function guiaStencil(r) {
  const { p } = r, f = (v) => v.toFixed(1).replace('.', ','), duas = r.placas.length === 2, claras = p.pintar === 'Zonas claras';
  const L = ['pp3d.pt — Stencil com a tua foto', '', `Tamanho${duas ? ' de cada placa' : ''}: ${f(r.largura)} × ${f(r.altura)} × ${f(r.espessura)} mm`,
    'Impressão: deitado como vem, sem suportes, camada de 0,2 mm, enchimento de 100 %. PETG aguenta melhor ser usado várias vezes.',
    'Deixa a mesa arrefecer antes de tirar a placa: as pontes são finas e partem se forem puxadas.', '', 'COMO PINTAR', ''];
  L.push(claras ? '  Usa tinta clara numa superfície escura: a tinta faz as zonas claras da foto.' : '  Usa tinta escura numa superfície clara: a tinta faz as sombras da foto.');
  if (p.uso === 'Papel e parede') L.push('  1. Prende a placa com fita de pintor, ou com cola em spray reposicionável, para não entrar tinta por baixo.', '  2. Tapa à volta com papel. Trabalha ao ar livre ou com a janela aberta, e com máscara.', '  3. Pinta de cima, a uns 25 cm, com várias passagens leves. Muita tinta de uma vez escorre.', '  4. Levanta a placa a direito, sem arrastar, e limpa-a antes de a tinta secar.');
  else if (p.uso === 'Tecido') L.push('  1. Lava e passa o tecido. Põe um cartão por dentro da camisola, para a tinta não passar para trás.', '  2. Prende bem a placa ao tecido esticado.', '  3. Usa tinta própria para tecido e uma esponja quase seca, sempre a bater na vertical, sem arrastar.', '  4. Levanta a placa a direito, deixa secar e fixa a tinta como diz a embalagem.');
  else L.push('  1. Segura a placa mesmo por cima do bolo ou da espuma, sem encostar.', '  2. Polvilha cacau, canela ou açúcar em pó com um passador fino.', '  3. Levanta a direito, sem inclinar.', '  Atenção: uma peça impressa em 3D não é um utensílio alimentar. As linhas das camadas guardam restos,', '  por isso não a encostes à comida e não a uses com cremes ou glacé.');
  if (duas) L.push('', 'DUAS CORES', '', `  1. Pinta primeiro com a "${r.placas[0].nome}".`, '  2. Antes de a levantar, marca a lápis os três furos pequenos da margem.', `  3. Deixa secar, põe a "${r.placas[1].nome}" com os furos em cima das marcas e pinta com a segunda cor.`);
  if (p.nome || p.data) L.push('', 'O texto lê-se bem com este lado virado para cima, tal como sai da mesa de impressão.');
  if (r.pontes) L.push('', `As ${r.pontes} pontes de ${f(p.ponte)} mm seguram as partes soltas (por exemplo, o branco dos olhos).`, 'Deixam um risco sem tinta, que podes retocar com um pincel fino.');
  if (r.avisos.length) L.push('', 'Avisos:', ...r.avisos.map((a) => `  ! ${a}`));
  return L.join('\r\n') + '\r\n';
}
