/**
 * Guia em PDF que acompanha os 3MF multicor: que cor/filamento vai em cada peça e como a
 * atribuir no slicer (Bambu Studio, OrcaSlicer, Anycubic Slicer Next, PrusaSlicer…).
 *
 * As peças vêm pela mesma ordem do 3MF (ficheiros3d.js: tresMf) — a peça i fica sugerida no
 * filamento i+1. Cada peça pode juntar várias partes da mesma cor (agrupar_por_cor): `nomes`.
 *
 *   guiaCoresPdf({ titulo, partes: [{ nome, nomes?, cor }], notas? }) → Buffer (PDF)
 */
import PDFDocument from 'pdfkit';

// Nomes aproximados das cores (para quem não lê hexadecimais)
const NOMES_CORES = [
  ['Preto', '#111111'], ['Cinzento escuro', '#4B5563'], ['Cinzento', '#9CA3AF'], ['Prateado', '#C0C0C0'],
  ['Branco', '#FFFFFF'], ['Bege', '#E8D9B5'], ['Castanho', '#7C4A21'], ['Vermelho', '#DC2626'],
  ['Bordeaux', '#7F1D1D'], ['Laranja', '#F97316'], ['Amarelo', '#FACC15'], ['Dourado', '#E0A526'],
  ['Verde', '#16A34A'], ['Verde escuro', '#14532D'], ['Verde claro', '#86EFAC'], ['Azul claro', '#38BDF8'],
  ['Azul', '#2563EB'], ['Azul escuro', '#1E3A8A'], ['Roxo', '#7C3AED'], ['Rosa', '#F472B6'],
];
const rgb = (hex) => {
  const h = String(hex || '#888888').replace('#', '').padEnd(6, '0');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
};
export function nomeCor(hex) {
  const [r, g, b] = rgb(hex);
  let melhor = NOMES_CORES[0][0], d0 = Infinity;
  for (const [nome, h] of NOMES_CORES) {
    const [r2, g2, b2] = rgb(h);
    // distância com pesos aproximados da perceção (verde pesa mais)
    const d = 2 * (r - r2) ** 2 + 4 * (g - g2) ** 2 + 3 * (b - b2) ** 2;
    if (d < d0) { d0 = d; melhor = nome; }
  }
  return melhor;
}

export function guiaCoresPdf({ titulo = 'Porta-chaves', partes = [], notas = [] } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `pp3d.pt — ${titulo}`, Author: 'pp3d.pt' } });
    const bufs = [];
    doc.on('data', (b) => bufs.push(b));
    doc.on('end', () => resolve(Buffer.concat(bufs)));
    doc.on('error', reject);

    const AZUL = '#1E3A8A', CINZA = '#475569';
    const larg = doc.page.width - 100;
    const n = partes.length;

    doc.fillColor(AZUL).font('Helvetica-Bold').fontSize(18).text('pp3d.pt', { continued: true })
      .fillColor('#111111').font('Helvetica').text(`  —  ${titulo}`);
    doc.moveDown(0.3).fillColor(CINZA).fontSize(11)
      .text(`Como atribuir as cores às peças do ficheiro 3MF (${n} ${n === 1 ? 'cor' : 'cores'}).`);
    doc.moveDown(1);

    // ── Tabela: filamento → cor → peças ──
    doc.fillColor('#111111').font('Helvetica-Bold').fontSize(13).text('1. Peças e cores');
    doc.moveDown(0.5);
    const x0 = 50, cols = [x0, x0 + 70, x0 + 230];
    doc.font('Helvetica-Bold').fontSize(10).fillColor(CINZA);
    doc.text('Filamento', cols[0], doc.y, { width: 70 });
    const yCab = doc.y - 12;
    doc.text('Cor', cols[1], yCab, { width: 150 });
    doc.text('Peça(s) no slicer', cols[2], yCab, { width: larg - 230 });
    doc.moveTo(x0, doc.y + 2).lineTo(x0 + larg, doc.y + 2).strokeColor('#CBD5E1').lineWidth(0.7).stroke();
    doc.moveDown(0.6);
    partes.forEach((p, i) => {
      if (doc.y > doc.page.height - 120) doc.addPage();
      const y = doc.y;
      const nomes = (p.nomes && p.nomes.length ? p.nomes : [p.nome]).join('\n');
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#111111').text(String(i + 1), cols[0] + 18, y, { width: 40 });
      doc.rect(cols[1], y - 1, 22, 16).fillAndStroke(p.cor || '#888888', '#64748B');
      doc.font('Helvetica').fontSize(10).fillColor('#111111')
        .text(`${nomeCor(p.cor)}  ${String(p.cor || '').toUpperCase()}`, cols[1] + 30, y + 2, { width: 125 });
      doc.text(nomes, cols[2], y + 2, { width: larg - 230 });
      const fim = Math.max(doc.y, y + 20);
      doc.moveTo(x0, fim + 3).lineTo(x0 + larg, fim + 3).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
      doc.y = fim + 8;
    });
    doc.x = 50;
    doc.moveDown(1);

    const passo = (t) => { doc.font('Helvetica').fontSize(10.5).fillColor('#111111').text(t, { width: larg, indent: 0, paragraphGap: 4 }); };
    const titulo2 = (t) => { if (doc.y > doc.page.height - 160) doc.addPage(); doc.moveDown(0.4).font('Helvetica-Bold').fontSize(13).fillColor('#111111').text(t, 50); doc.moveDown(0.3); };

    titulo2('2. Bambu Studio, OrcaSlicer e Anycubic Slicer Next');
    passo('1) Abre o ficheiro .3mf (arrasta-o para o slicer ou Ficheiro > Importar). Se perguntar se queres carregar como um único objeto com várias peças, responde Sim.');
    passo(`2) No painel Filamento (à esquerda), carrega no + até teres ${n} filamentos. Põe em cada um a cor da tabela acima — ou, com AMS / ACE, faz corresponder cada número a um slot com essa cor.`);
    passo('3) Na lista de objetos (à direita), carrega na seta ao lado do objeto para ver as peças. Cada peça tem o nome da tabela.');
    passo('4) Confirma o filamento de cada peça: clica no número do filamento ao lado do nome (ou botão direito > Alterar filamento) e escolhe o da tabela. Normalmente já vem atribuído; se tudo aparecer numa cor, é porque faltam filamentos no passo 2.');
    passo('5) Verifica na vista 3D que cada zona tem a cor certa, fatia e imprime.');

    titulo2('3. PrusaSlicer');
    passo('Abre o .3mf, expande o objeto na lista à direita e, na coluna Extrusor, escolhe para cada peça o número da tabela. Em impressoras com MMU, põe os filamentos pela mesma ordem.');

    titulo2('4. Dicas');
    passo(`- Se a tua impressora tem menos de ${n} slots de filamento, escolhe no pp3d.pt menos cores para a imagem, ou usa nos textos e no contorno as cores que já usas noutras peças: as peças com a mesma cor ficam no mesmo filamento.`);
    passo('- Não mexas na posição das peças dentro do objeto: estão encaixadas umas nas outras (as cores ficam lado a lado na mesma camada).');
    passo('- Imprime com a peça deitada como vem no ficheiro, sem suportes.');
    for (const nota of notas) passo(`- ${nota}`);

    if (doc.y < doc.page.height - 90) doc.moveDown(1).font('Helvetica').fontSize(9).fillColor('#94A3B8').text('Gerado automaticamente por pp3d.pt', 50);
    doc.end();
  });
}
