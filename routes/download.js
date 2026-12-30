import { guiaCoresPdf } from '../app/guiaCores.js';
import { parteAtiva, corParte } from '../lib/partes.js';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { spawn } from 'child_process';
import archiver from 'archiver';
import { v4 as uuid } from 'uuid';
import { createClient } from '@supabase/supabase-js';
import { PassThrough } from 'stream';
import Jimp from 'jimp';
import { alinharCamadasHueforge, generateHueforgeStl, generateBookmarkStl, generateLithophaneFlatStl, generateLithophaneCurvedStl, generateLithophaneSphereStl } from '../app/hueforge-stl.js';
import { frameImage, aspectForFamily, targetLongPxForFamily, heightFracBeerLambert, litoFracLuz, esferaGeometria } from '../app/image-proc.js';
import { buildHueforgeTxt }   from './gerar-stl-pro.js';
import { buildLitofaniaTxt } from '../app/litofania-guia.js';
import { gerarParedesCubo, cuboBaseScad, cuboTampaScad } from '../app/litofaniaCubo.js';
import { caixaLuzGeometria, caixaLuzBaseScad, guiaCaixaLuz } from '../app/litofaniaCaixaLuz.js';
import { gerarTermoformagem, guiaTermoformagem, glifoDeOpentype, fonteTermo } from '../app/termoformagem.js';
import opentype from 'opentype.js';
import { tipoDesign } from '../lib/tipoDesign.js';
import { GERADORES_ILUMINARIA, gerarIluminaria, trisParaStl } from '../app/iluminarias.js';
import { GERADORES_BORDADO } from '../app/bordadoContas.js';
import { GERADOR_RODAS, gerarRodas, guiaRodas } from '../app/rodasDentadas.js';
import { ficheirosBordado } from '../app/bordadoFicheiros.js';
import { scadVars }           from '../lib/scad.js';
import { aplicarAjusteTexto } from '../lib/textFit.js';
import { aplicarLogo } from '../lib/logo.js';
import { aplicarBaseFechada } from '../lib/baseFechada.js';
import { temLicencaComercial } from '../lib/licenca.js';
import { ENGINE_VETOR, gerarFicheirosVetor, validarCaminhoImagem, obterVetor } from '../app/vetorPortachaves.js';
import { tresMf, lerStl, stlBinario } from '../app/ficheiros3d.js';
import { marcaCtx, marcarPartes, filtroFicheiros, alvoMarca } from '../lib/marca.js';
import { fatiasParaTriangulos } from '../app/vetorGeom.js';
import { construirCaixaLuzLogo, guiaCaixaLuzLogo } from '../app/caixaLuzLogo.js';
import { vetorizarLinhasSvg } from '../app/vetorLinhas.js';
import { construirCaixaLuzNeon, guiaCaixaLuzNeon } from '../app/caixaLuzNeon.js';
import { ficheirosQuadro } from '../app/quadroFicheiros.js';
import { ENGINE_QUADRO } from '../app/quadroFoto.js';
import { ficheirosStencil } from '../app/stencilFicheiros.js';
import { ENGINE_STENCIL } from '../app/stencilFoto.js';
import { ficheirosSombra } from '../app/caixaSombraFicheiros.js';
import { ENGINE_SOMBRA } from '../app/caixaSombra.js';

const OPENSCAD_BIN = 'openscad';
const TMP_DIR = path.join(process.cwd(), 'tmp');

if (!fs.existsSync(TMP_DIR)) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

async function getUser(req) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) throw new Error('UNAUTHORIZED');
  const token = authHeader.replace('Bearer ', '');
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) throw new Error('UNAUTHORIZED');
  return data.user;
}

async function gerarSTL({ scadTemplate, params, outFile }) {
  const scadFile = outFile.replace('.stl', '.scad');

  // scadVars escapa aspas/barras e valida as chaves (antes, um nome com `"`
  // partia o ficheiro ou permitia injectar código SCAD).
  const vars = scadVars(params);

  // Template primeiro, vars depois — "last wins" no OpenSCAD garante que o modo injetado prevalece
  fs.writeFileSync(scadFile, `${scadTemplate}\n\n${vars}\n`);

  await new Promise((resolve, reject) => {
    const p = spawn(OPENSCAD_BIN, ['-o', outFile, scadFile]);

    let stderrOutput = '';
    p.stderr.on('data', (data) => { stderrOutput += data.toString(); });

    const timeout = setTimeout(() => {
      p.kill();
      reject(new Error('OpenSCAD timeout após 60s'));
    }, 60000);

    p.on('close', code => {
      clearTimeout(timeout);
      if (stderrOutput) console.log('OpenSCAD stderr:', stderrOutput);
      if (code !== 0) {
        return reject(new Error(`OpenSCAD failed com código ${code}`));
      }
      resolve();
    });

    p.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  if (!fs.existsSync(outFile)) {
    throw new Error(`STL não foi gerado: ${outFile}`);
  }
}

async function uploadToStorage(filePath, storagePath, mimeType) {
  try {
    console.log('A fazer upload para Storage:', storagePath);
    const buffer = fs.readFileSync(filePath);
    console.log('Tamanho do buffer:', buffer.length, 'bytes');

    const { error } = await supabase.storage
      .from('user-stls')
      .upload(storagePath, buffer, { contentType: mimeType, upsert: true });

    if (error) {
      console.error('Erro no upload Storage:', JSON.stringify(error));
      return null;
    }

    const { data: signedData, error: signedError } = await supabase.storage
      .from('user-stls')
      .createSignedUrl(storagePath, 60 * 60 * 24 * 365);

    if (signedError) {
      console.error('Erro ao criar URL assinado:', JSON.stringify(signedError));
      return null;
    }

    console.log('✅ Upload OK');
    return signedData?.signedUrl ?? null;
  } catch (err) {
    console.error('Erro uploadToStorage:', err);
    return null;
  }
}

/**
 * Modelos multicor (generation_schema.multicor), p.ex. a etiqueta de mochila:
 *
 *   "multicor": {
 *     "param_impressao": "impressao",       // param do select AMS / Sem AMS
 *     "troca_cor_mm": 3.5,                  // altura da troca de cor sem AMS (ou "troca_cor_param")
 *     "partes": [ { "modo": "base",  "nome": "Placa", "cor_param": "cor_base"  }, ... ]
 *   }
 *
 * Com AMS: o template corre uma vez por parte (modo = parte.modo) e as malhas vão
 * para um 3MF com uma peça por cor (Bambu Studio / Orca atribuem um filamento a cada).
 * Sem AMS: um STL único (modo = "tudo") + LEIA-ME com a camada da troca de cor — ou, com
 * "sem_ams_ficheiros", peças separadas para imprimir cada uma na sua cor e colar.
 * Partes vazias (p.ex. sem texto) não geram ficheiro e são saltadas; a 1.ª é obrigatória.
 * Partes com "so_quando" / "min_param" só correm quando se aplicam (lib/partes.js); "cor_auto_param"
 * dá a cor quando o cor_param está vazio (p.ex. a cor detetada na imagem, <zona>_c<i>_hex);
 * "agrupar_por_cor": true junta numa só peça do 3MF as partes com a mesma cor.
 * "sem_ams_juntar_partes": true faz o STL sem AMS juntando as partes (sem o modo "tudo").
 */
/**
 * Ficheiros separados (generation_schema.ficheiros ou multicor.ficheiros_extra): o template corre
 * uma vez por ficheiro, com os parâmetros do cliente + os do ficheiro, p.ex.
 *   "ficheiros": [ { "nome": "suporte.stl", "params": { "peca": "Suporte" } },
 *                  { "nome": "parafusos.stl", "params": { "peca": "Parafusos" } } ]
 * Ficheiros vazios são saltados (menos o 1.º). Vários ficheiros → ZIP (mais abaixo).
 */
export async function gerarFicheirosSeparados({ design, params, base, lista }) {
  const out = [];
  // "so_quando": { "<param>": "<valor>" } (opcional) — o ficheiro só sai com esse valor
  const ativos = lista.filter(f => parteAtiva(f, params));
  for (const [i, f] of ativos.entries()) {
    const nome = String(f.nome || `parte_${i + 1}.stl`).replace(/[^\w.-]+/g, '_');
    const stlPath = `${base}_f${i}.stl`;
    try {
      await gerarSTL({ scadTemplate: design.scad_template, params: { ...params, ...(f.params || {}) }, outFile: stlPath });
    } catch (e) {
      if (i === 0) throw e;
      console.log(`Ficheiros: "${nome}" vazio, saltado`);
      continue;
    }
    out.push({ name: nome, path: stlPath });
  }
  return out;
}

export function semAms(cfg, params) {
  const v = String(params?.[cfg.param_impressao || 'impressao'] ?? '');
  return /^sem/i.test(v.trim());
}

export async function gerarMulticor({ design, params, base, nomeBase }) {
  const cfg = design.generation_schema.multicor;
  // partes com so_quando / min_param (lib/partes.js) só correm quando se aplicam
  const partesCfg = (Array.isArray(cfg.partes) ? cfg.partes : []).filter((p, i) => i === 0 || parteAtiva(p, params));

  if (semAms(cfg, params) && Array.isArray(cfg.sem_ams_ficheiros) && cfg.sem_ams_ficheiros.length) {
    // Sem AMS, peças separadas para imprimir cada uma na sua cor e colar (p.ex. a auréola do anjo):
    //   "sem_ams_ficheiros": [ { "nome": "anjo.stl", "params": { "modo": "corpo" } }, … ]
    const fx = await gerarFicheirosSeparados({ design, params, base, lista: cfg.sem_ams_ficheiros });
    if (Array.isArray(cfg.texto_sem_ams) && cfg.texto_sem_ams.length) {
      const txtPath = `${base}_leia-me.txt`;
      await fsp.writeFile(txtPath, [`pp3d.pt — ${design.nome}`, '', ...cfg.texto_sem_ams.map(String), ''].join('\r\n'), 'utf8');
      fx.push({ name: 'LEIA-ME_impressao.txt', path: txtPath });
    }
    return fx;
  }

  if (semAms(cfg, params)) {
    const stlPath = `${base}.stl`;
    if (cfg.sem_ams_juntar_partes) {
      // "sem_ams_juntar_partes": true — em vez do modo "tudo" (o OpenSCAD do servidor demora minutos
      // a unir as partes com o CGAL), gera cada parte como no 3MF e junta os triângulos num só STL.
      // O slicer trata as partes encostadas como uma peça.
      const todos = [];
      for (const [i, p] of partesCfg.entries()) {
        const sp = `${base}_j${i}.stl`;
        try {
          await gerarSTL({ scadTemplate: design.scad_template, params: { ...params, modo: p.modo }, outFile: sp });
        } catch (e) {
          if (i === 0) throw e;
          continue;
        }
        const tri = lerStl(await fsp.readFile(sp));
        for (let k = 0; k < tri.length; k++) todos.push(tri[k]);
        fsp.unlink(sp).catch(() => {});
        fsp.unlink(sp.replace('.stl', '.scad')).catch(() => {});
      }
      await fsp.writeFile(stlPath, stlBinario(todos, nomeBase));
    } else {
      await gerarSTL({ scadTemplate: design.scad_template, params: { ...params, modo: 'tudo' }, outFile: stlPath });
    }
    // altura da troca de cor: fixa (troca_cor_mm) ou lida de um parâmetro (troca_cor_param, p.ex. a espessura da base)
    const z = Number(cfg.troca_cor_param ? params[cfg.troca_cor_param] : cfg.troca_cor_mm);
    const cores = partesCfg.map(p => `  • ${p.nome}: ${corParte(p, params).toUpperCase()}`);
    // cfg.texto_sem_ams (opcional): linhas próprias do modelo, quando não há troca de cor por
    // altura (p.ex. nome flexível: as cores são por letra, não por camada).
    const proprias = Array.isArray(cfg.texto_sem_ams) ? cfg.texto_sem_ams.map(String) : null;
    const guia = [
      `pp3d.pt — ${design.nome}`,
      '',
      ...(proprias ?? ['Impressão sem AMS (uma cor de cada vez):']),
      ...(!proprias && Number.isFinite(z) ? [
        `  1. Começa com a cor da ${partesCfg[0]?.nome?.toLowerCase() || 'base'}.`,
        `  2. No slicer, adiciona uma troca de cor (Color Change / Pause / M600) na camada dos ${z.toFixed(2)} mm.`,
        '  3. Troca o filamento: tudo o que está em relevo acima dessa altura sai na 2.ª cor.',
        ...(partesCfg.length > 2 ? ['     (sem AMS, as partes em relevo — ' + partesCfg.slice(1).map(p => p.nome.toLowerCase()).join(' e ') + ' — ficam na mesma cor)'] : []),
      ] : []),
      '',
      'Cores escolhidas:',
      ...cores,
      '',
      'Dica: com AMS / multi-material escolhe "AMS" e recebes um 3MF com uma peça por cor.',
      '',
    ].join('\r\n');
    const txtPath = `${base}_leia-me.txt`;
    await fsp.writeFile(txtPath, guia, 'utf8');
    return [{ name: `${nomeBase}.stl`, path: stlPath }, { name: 'LEIA-ME_impressao.txt', path: txtPath }];
  }

  const partes = [];
  for (const [i, p] of partesCfg.entries()) {
    const stlPath = `${base}_${p.modo}.stl`;
    try {
      await gerarSTL({ scadTemplate: design.scad_template, params: { ...params, modo: p.modo }, outFile: stlPath });
    } catch (e) {
      if (i === 0) throw e;           // sem base não há etiqueta
      console.log(`Multicor: parte "${p.modo}" vazia, saltada`);
      continue;
    }
    const tri = lerStl(await fsp.readFile(stlPath));
    fsp.unlink(stlPath).catch(() => {});
    fsp.unlink(stlPath.replace('.stl', '.scad')).catch(() => {});
    if (!tri.length) continue;
    const cor = corParte(p, params);
    // agrupar_por_cor: partes com a mesma cor juntam-se numa só peça (um filamento do AMS)
    const igual = cfg.agrupar_por_cor ? partes.find(q => q.cor.toUpperCase() === cor.toUpperCase()) : null;
    if (igual) { for (let k = 0; k < tri.length; k++) igual.tri.push(tri[k]); if (!igual.nomes.includes(p.nome)) igual.nomes.push(p.nome); continue; }
    partes.push({ nome: p.nome, nomes: [p.nome], cor, tri });
  }
  const p3mf = `${base}.3mf`;
  await fsp.writeFile(p3mf, await tresMf(partes, nomeBase));
  // Guia em PDF: que filamento/cor vai em cada peça e como atribuir no slicer (app/guiaCores.js).
  // multicor.notas_guia (opcional): linhas próprias do modelo no fim do guia.
  const guiaPath = `${base}_guia.pdf`;
  await fsp.writeFile(guiaPath, await guiaCoresPdf({
    titulo: design.nome || nomeBase,
    partes,
    notas: Array.isArray(cfg.notas_guia) ? cfg.notas_guia.map(String) : [],
  }));
  // multicor.ficheiros_extra: peças de uma só cor noutro ficheiro (p.ex. os parafusos do suporte)
  const extra = Array.isArray(cfg.ficheiros_extra) && cfg.ficheiros_extra.length
    ? await gerarFicheirosSeparados({ design, params, base: `${base}_extra`, lista: cfg.ficheiros_extra })
    : [];
  return [{ name: `${nomeBase}.3mf`, path: p3mf }, { name: 'Como_atribuir_as_cores.pdf', path: guiaPath }, ...extra];
}

// Fontes do texto na rede do enfeite termoformado (app/termoformagem.js: FONTES_TERMO)
const fontesTermo = new Map();
function glifoFonteTermo(id) {
  const f = fonteTermo(id);
  if (!fontesTermo.has(f.ttf)) {
    const dir = process.env.FONTS_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'fonts');
    const buf = fs.readFileSync(path.join(dir, f.ttf));
    fontesTermo.set(f.ttf, glifoDeOpentype(opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))));
  }
  return fontesTermo.get(f.ttf);
}

function cleanupFiles(files) {
  files.forEach(f => {
    fs.unlink(f.path, () => {});
    fs.unlink(f.path.replace('.stl', '.scad'), () => {});
  });
}

export async function downloadStl(req, res) {
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).send('SERVER_MISCONFIGURED');
    }

    const user = await getUser(req);
    const { design_id, params } = req.body;

    console.log('Download request — design_id:', design_id, 'params:', JSON.stringify(params));

    if (!design_id || !params) {
      return res.status(400).send('INVALID_REQUEST');
    }

    // Buscar design
    const { data: design, error: designError } = await supabase
      .from('prod_designs')
      .select('scad_template, generation_schema, nome, familia, acesso_maker, requer_licenca_comercial, marca_pp3d')
      .eq('id', design_id)
      .single();

    if (designError || !design) {
      console.error('Design não encontrado:', designError);
      return res.status(404).send('DESIGN_NOT_FOUND');
    }

    // Modelos exclusivos para makers com licença comercial (lib/licenca.js)
    if (design.requer_licenca_comercial && !(await temLicencaComercial(supabase, user.id))) {
      return res.status(403).send('COMMERCIAL_LICENSE_REQUIRED');
    }

    // Verificar plano e limite de downloads
    const { data: perfil } = await supabase
      .from('prod_perfis')
      .select('plano, downloads_mes, downloads_limite, downloads_comprados, role')
      .eq('id', user.id)
      .single();

    if (!perfil) return res.status(402).send('PROFILE_NOT_FOUND');

    // Marca "Made by PP3D" nas costas (lib/marca.js): só o admin, só nos produtos com marca_pp3d.ativo
    const querMarca = [1, true, '1'].includes(params.marca_pp3d) && perfil.role === 'admin' && !!design.marca_pp3d?.ativo;
    const ctxMarca = querMarca ? {
      aplica: filtroFicheiros(design.marca_pp3d.ficheiros),
      cor: /^#[0-9a-f]{6}$/i.test(params.cor_marca ?? '') ? params.cor_marca : '#159AE3',
      alvo: alvoMarca(params),
      info: [], avisos: [],
    } : null;
    if (ctxMarca) marcaCtx.enterWith(ctxMarca);

    // Pode descarregar se tiver downloads comprados (avulsos) OU quota mensal disponível
    const temComprados = (perfil.downloads_comprados ?? 0) > 0;
    const temQuota     = perfil.downloads_mes < perfil.downloads_limite;
    if (!temComprados && !temQuota) {
      return res.status(402).send('DOWNLOAD_LIMIT_REACHED');
    }

    // Normalizar params
    const paramsNormalizados = {
      ...params,
      tem_tampa: params.tem_tampa ? 1 : 0,
    };

    // Factores esc_* de ajuste do texto (só designs com generation_schema.ajuste_texto)
    aplicarAjusteTexto(design.generation_schema, paramsNormalizados);
    // Logótipo (generation_schema.logo): o caminho tem de ser do próprio utilizador
    await aplicarLogo(design.generation_schema, paramsNormalizados, user.id);
    // "Fundo todo fechado": silhueta cheia da imagem para a base (lib/baseFechada.js)
    aplicarBaseFechada(design.generation_schema, paramsNormalizados);

    // Porta-chaves de imagem a cores (SVG/PNG → cores vetoriais; STL/ZIP/3MF)
    const isVetor = design.generation_schema?.engine === ENGINE_VETOR;
    if (isVetor) validarCaminhoImagem(paramsNormalizados.image_path, user.id);

    // Processar imagem se existir (HueForge e portachaves com imagem)
    const tempImageFiles = [];
    let coresDetectadas = null; // preenchido abaixo em modo_cor; usado no .txt do HueForge mais à frente
    // Tipo de gerador (engine ou família) — a família é só a categoria da loja
    const tipo = tipoDesign(design);
    const isCubo = tipo === 'litofania-cubo';
    const isCaixaLuzLito = tipo === 'litofania-caixa-luz';
    const isTermo = tipo === 'termoformagem-molde' || tipo === 'termoformagem-enfeite';
    const isCaixaLuzLogo = tipo === 'caixa-luz-logo';
    const isCaixaLuzNeon = tipo === 'caixa-luz-neon';
    const isStencil = tipo === ENGINE_STENCIL, isSombra = tipo === ENGINE_SOMBRA, isQuadro = tipo === ENGINE_QUADRO || isStencil || isSombra;
    if (isQuadro) validarCaminhoImagem(paramsNormalizados.image_path, user.id);
    if (isSombra && paramsNormalizados.fundo === 'Outra') validarCaminhoImagem(paramsNormalizados.fundo_path, user.id);
    if (!isVetor && !isQuadro && !isCubo && !isCaixaLuzLito && !isTermo && !isCaixaLuzLogo && !isCaixaLuzNeon && typeof paramsNormalizados.image_path === 'string' && paramsNormalizados.image_path.startsWith('uploads/')) {
      const imgUid = uuid();
      const rawPath  = path.join(TMP_DIR, `img_raw_${imgUid}.png`);
      const procPath = path.join(TMP_DIR, `img_proc_${imgUid}.png`);
      tempImageFiles.push(rawPath, procPath);

      // Descarregar do Supabase Storage
      const { data: imgData, error: imgErr } = await supabase.storage
        .from('makers_pro_stl_prod')
        .download(paramsNormalizados.image_path);
      if (imgErr || !imgData) throw new Error(`Erro ao descarregar imagem: ${imgErr?.message}`);
      await fsp.writeFile(rawPath, Buffer.from(await imgData.arrayBuffer()));

      // Enquadrar (igual ao preview: ajuste/zoom/posição). Ficheiro de
      // download real — grelha escala com o tamanho físico da peça (mm),
      // ver targetLongPxForFamily em image-proc.js.
      const familiaImg = tipo;
      const rawImg = await Jimp.read(rawPath);
      const img = await frameImage(rawImg, {
        targetLong: targetLongPxForFamily(familiaImg, paramsNormalizados),
        aspect: aspectForFamily(familiaImg, paramsNormalizados),
        fit: paramsNormalizados.img_ajuste ?? 'Preencher',   // igual à pré-visualização
        zoom: paramsNormalizados.img_zoom,
        posX: paramsNormalizados.img_pos_x,
        posY: paramsNormalizados.img_pos_y,
      });
      // Ajustes de imagem
      const contraste = Number(paramsNormalizados.contraste ?? 0);
      const brilho    = Number(paramsNormalizados.brilho    ?? 0);
      if (contraste !== 0) img.contrast(Math.max(-1, Math.min(1, contraste)));
      if (brilho    !== 0) img.brightness(Math.max(-1, Math.min(1, brilho)));

      // ── Modo cor ou P&B ───────────────────────────────────────────────
      const numCores = Math.max(2, Math.min(6, Number(paramsNormalizados.num_cores ?? 4)));
      const n = numCores;
      const iw = img.getWidth(), ih = img.getHeight();
      const modoCor = paramsNormalizados.modo_cor === true || paramsNormalizados.modo_cor === 1;

      if (modoCor) {
        const pixels = [];
        img.scan(0, 0, iw, ih, function (x, y, idx) {
          pixels.push([this.bitmap.data[idx], this.bitmap.data[idx+1], this.bitmap.data[idx+2]]);
        });
        // k-means++ para centros iniciais mais distintos
        let centers = [pixels[Math.floor(Math.random() * pixels.length)].slice()];
        while (centers.length < n) {
          const dists = pixels.map(([r,g,b]) => Math.min(...centers.map(([cr,cg,cb]) => (r-cr)**2+(g-cg)**2+(b-cb)**2)));
          const total = dists.reduce((a,b) => a+b, 0);
          let rr = Math.random() * total;
          let chosen = pixels[pixels.length-1].slice();
          for (let i = 0; i < pixels.length; i++) { rr -= dists[i]; if (rr <= 0) { chosen = pixels[i].slice(); break; } }
          centers.push(chosen);
        }
        for (let iter = 0; iter < 20; iter++) {
          const sums = Array.from({ length: n }, () => [0, 0, 0]);
          const counts = new Array(n).fill(0);
          for (const [r, g, b] of pixels) {
            let best = 0, bestD = Infinity;
            for (let i = 0; i < n; i++) {
              const d = (r-centers[i][0])**2 + (g-centers[i][1])**2 + (b-centers[i][2])**2;
              if (d < bestD) { bestD = d; best = i; }
            }
            sums[best][0] += r; sums[best][1] += g; sums[best][2] += b;
            counts[best]++;
          }
          centers = centers.map((c, i) => counts[i] > 0
            ? [sums[i][0]/counts[i], sums[i][1]/counts[i], sums[i][2]/counts[i]]
            : c);
        }
        const lum = ([r, g, b]) => 0.299*r + 0.587*g + 0.114*b;
        centers.sort((a, b) => lum(a) - lum(b));
        coresDetectadas = centers.map(([r, g, b]) =>
          '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
        );
        // Altura contínua por translucidez (Beer-Lambert), não por cluster
        // discreto — coresDetectadas diz que filamento carregar em cada
        // banda; a luminância do próprio pixel decide a altura dentro da
        // banda, dando transição suave em vez de patamar plano.
        img.scan(0, 0, iw, ih, function (x, y, idx) {
          const r = this.bitmap.data[idx], g = this.bitmap.data[idx+1], b = this.bitmap.data[idx+2];
          const luminancia = 0.299*r + 0.587*g + 0.114*b;
          const q = Math.round(heightFracBeerLambert(luminancia, n) * 255);
          this.bitmap.data[idx] = this.bitmap.data[idx+1] = this.bitmap.data[idx+2] = q;
        });
      } else {
        // grayscale + auto-contraste + altura contínua: imagens de baixo
        // contraste deixam de sair todas no mesmo nível (relevo plano).
        img.grayscale();
        img.normalize();
        // Litofânias: espessura pela transmissão de luz (litoFracLuz). As bandas
        // Beer-Lambert são para o HueForge (trocas de filamento por camada).
        const lito = familiaImg.startsWith('litofania');
        img.scan(0, 0, iw, ih, function (x, y, idx) {
          const gray = this.bitmap.data[idx];
          const q    = lito
            ? Math.round(litoFracLuz(gray, paramsNormalizados.esp_min ?? 0.6, paramsNormalizados.esp_max ?? 3.0) * 255)
            : Math.round(heightFracBeerLambert(gray, n) * 255);
          this.bitmap.data[idx] = this.bitmap.data[idx+1] = this.bitmap.data[idx+2] = q;
        });
      }

      await img.writeAsync(procPath);

      paramsNormalizados.image_path = procPath;
      paramsNormalizados.image_w    = img.getWidth();
      paramsNormalizados.image_h    = img.getHeight();
    }

    // Gerar STL(s) conforme a família
    const jobId = uuid();
    const base = path.join(TMP_DIR, jobId);
    const files = [];

    const JS_FAMILIES_DL = ['hueforge', 'marcadores', 'portachaves', 'litofania', 'litofania-curva', 'litofania-esfera'];
    const isHueforgeFamily = JS_FAMILIES_DL.includes(tipo);
    const isCaixa = tipo === 'caixas';
    const isLetras = tipo === 'letras-decorativas';
    const isCaixaLuz = tipo === 'letras-caixa-luz';

    if (GERADORES_BORDADO.includes(tipo)) {
      // Ponto cruz e contas com letras (app/bordadoContas.js — o MESMO código da pré-visualização)
      const nomeBase = String(design.nome || design_id).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'pp3d';
      for await (const f of ficheirosBordado(tipo, paramsNormalizados, { titulo: design.nome, nomeBase })) {
        const p = `${base}_${f.name}`;
        await fsp.writeFile(p, f.buffer);
        files.push({ name: f.name, path: p });
      }
    } else if (tipo === GERADOR_RODAS) {
      // Rodas dentadas (app/rodasDentadas.js — o MESMO código da pré-visualização): um STL por peça + LEIA-ME nos conjuntos
      const rodas = gerarRodas(paramsNormalizados);
      for (const q of rodas.pecas) {
        const p = `${base}_${q.ficheiro}`;
        await fsp.writeFile(p, stlBinario(q.tri, q.id));
        files.push({ name: q.ficheiro, path: p });
      }
      if (rodas.pecas.length > 1) {
        const p = `${base}_rodas.txt`;
        await fsp.writeFile(p, guiaRodas(rodas), 'utf8');
        files.push({ name: 'LEIA-ME.txt', path: p });
      }
    } else if (GERADORES_ILUMINARIA.includes(tipo)) {
      // Iluminárias: peça (JS) + base (OpenSCAD) + guia
      const { stl, scad, txt } = gerarIluminaria(tipo, paramsNormalizados, { final: true });
      const pecaPath = `${base}_iluminaria.stl`;
      await fsp.writeFile(pecaPath, stl);
      files.push({ name: 'iluminaria.stl', path: pecaPath });
      const basePath = `${base}_base.stl`;
      await gerarSTL({ scadTemplate: scad, params: {}, outFile: basePath });
      files.push({ name: 'base.stl', path: basePath });
      const guiaPath = `${base}_guia.txt`;
      await fsp.writeFile(guiaPath, txt, 'utf8');
      files.push({ name: 'guia_iluminaria.txt', path: guiaPath });
    } else if (isCubo) {
      // Litofânia Cubo: paredes (JS) + base e tampa (OpenSCAD) + guia
      const baixarImagem = async (caminho) => {
        if (!caminho.startsWith(`uploads/${user.id}/`)) throw new Error('Imagem inválida.');
        const { data, error } = await supabase.storage.from('makers_pro_stl_prod').download(caminho);
        if (error || !data) throw new Error(`Erro ao descarregar imagem: ${error?.message}`);
        return Buffer.from(await data.arrayBuffer());
      };
      const { stl, geo } = await gerarParedesCubo({ params: paramsNormalizados, baixarImagem, final: true });
      const paredesPath = `${base}_paredes.stl`;
      await fsp.writeFile(paredesPath, stl);
      files.push({ name: 'cubo_paredes_litofania.stl', path: paredesPath });
      const basePath = `${base}_base.stl`;
      await gerarSTL({ scadTemplate: cuboBaseScad(geo), params: {}, outFile: basePath });
      files.push({ name: 'cubo_base.stl', path: basePath });
      const tampaPath = `${base}_tampa.stl`;
      await gerarSTL({ scadTemplate: cuboTampaScad(geo), params: {}, outFile: tampaPath });
      files.push({ name: 'cubo_tampa.stl', path: tampaPath });
      const guiaPath = `${base}_guia.txt`;
      await fsp.writeFile(guiaPath, buildLitofaniaTxt({ cubo: true, geoCubo: geo, espMin: geo.espMin, espMax: geo.espMax }), 'ascii');
      files.push({ name: 'guia_cubo_litofania.txt', path: guiaPath });
    } else if (isCaixaLuzLito) {
      // Litofânia Caixa de Luz: painel (JS, igual à litofania plana) + base com luz (OpenSCAD) + guia
      if (typeof paramsNormalizados.image_path !== 'string' || !paramsNormalizados.image_path.startsWith('uploads/')) {
        throw Object.assign(new Error('Carrega uma imagem.'), { status: 400 });
      }
      const { data: imgData, error: imgErr } = await supabase.storage
        .from('makers_pro_stl_prod')
        .download(paramsNormalizados.image_path);
      if (imgErr || !imgData) throw new Error(`Erro ao descarregar imagem: ${imgErr?.message}`);
      const rawImg = await Jimp.read(Buffer.from(await imgData.arrayBuffer()));

      const geoCaixa = caixaLuzGeometria(paramsNormalizados);
      const imgCaixa = await frameImage(rawImg, {
        targetLong: targetLongPxForFamily('litofania', paramsNormalizados),
        aspect: aspectForFamily('litofania', paramsNormalizados),
        fit: paramsNormalizados.img_ajuste ?? 'Preencher',
        zoom: paramsNormalizados.img_zoom,
        posX: paramsNormalizados.img_pos_x,
        posY: paramsNormalizados.img_pos_y,
      });
      imgCaixa.grayscale();
      imgCaixa.normalize();
      const icw = imgCaixa.getWidth(), ich = imgCaixa.getHeight();
      imgCaixa.scan(0, 0, icw, ich, function (x, y, idx) {
        const gray = this.bitmap.data[idx];
        const q = Math.round(litoFracLuz(gray, geoCaixa.espMin, geoCaixa.espMax) * 255);
        this.bitmap.data[idx] = this.bitmap.data[idx + 1] = this.bitmap.data[idx + 2] = q;
      });
      const heightmapCaixa = Array.from({ length: ich }, (_, r) =>
        Array.from({ length: icw }, (_, c) => imgCaixa.bitmap.data[imgCaixa.getPixelIndex(c, r)] / 255));

      const painelBuffer = generateLithophaneFlatStl({
        heightmap: heightmapCaixa,
        largura: geoCaixa.larguraMm, altura: geoCaixa.alturaMm,
        espMax: geoCaixa.espMax, espMin: geoCaixa.espMin, moldura: geoCaixa.molduraMm,
      });
      const painelPath = `${base}_painel.stl`;
      await fsp.writeFile(painelPath, painelBuffer);
      files.push({ name: 'painel_litofania.stl', path: painelPath });

      const basePath = `${base}_base.stl`;
      await gerarSTL({ scadTemplate: caixaLuzBaseScad(geoCaixa), params: {}, outFile: basePath });
      files.push({ name: 'base_caixa_luz.stl', path: basePath });

      const guiaPath = `${base}_guia.txt`;
      await fsp.writeFile(guiaPath, guiaCaixaLuz(geoCaixa), 'ascii');
      files.push({ name: 'guia_caixa_luz.txt', path: guiaPath });
    } else if (isTermo) {
      // Termoformagem (app/termoformagem.js — o MESMO código da pré-visualização no browser):
      // kit de molde (macho + fêmea + moldura em 2 peças) ou enfeite em 2 metades (moldes em
      // cúpula + 2 folhas em rede + parafuso com argola). Forma pronta ou imagem/SVG do cliente.
      const usaImagem = paramsNormalizados.fonte !== 'pronta';
      let vetor = null;
      if (usaImagem) {
        if (typeof paramsNormalizados.image_path !== 'string' || !paramsNormalizados.image_path.startsWith(`uploads/${user.id}/`)) {
          throw Object.assign(new Error('Carrega uma imagem/SVG ou escolhe uma forma pronta.'), { status: 400 });
        }
        vetor = await obterVetor(paramsNormalizados.image_path, paramsNormalizados);
      }
      // Enfeite: texto ou SVG na rede de cada metade (marca_a_* / marca_b_*)
      const marcas = {};
      if (tipo === 'termoformagem-enfeite') {
        for (const lado of ['a', 'b']) {
          const t = paramsNormalizados[`marca_${lado}_tipo`];
          if (t === 'texto' && String(paramsNormalizados[`marca_${lado}_texto`] ?? '').trim()) {
            marcas[lado] = { glifo: glifoFonteTermo(paramsNormalizados[`marca_${lado}_fonte`]) };
          } else if (t === 'svg') {
            const ip = paramsNormalizados[`marca_${lado}_image_path`];
            validarCaminhoImagem(ip, user.id);
            marcas[lado] = { vetor: await obterVetor(ip, { num_cores: 1, remover_fundo: 1, tolerancia: 40 }) };
          }
        }
      }
      const rt = gerarTermoformagem(vetor, paramsNormalizados, { final: true, modelo: tipo === 'termoformagem-enfeite' ? 'enfeite' : null, marcas });
      for (const pc of rt.pecas) {
        const pPath = `${base}_${pc.ficheiro}`;
        await fsp.writeFile(pPath, trisParaStl(pc.tris));
        files.push({ name: pc.ficheiro, path: pPath });
      }
      const guiaPath = `${base}_guia.txt`;
      await fsp.writeFile(guiaPath, guiaTermoformagem(rt.g, rt), 'ascii');
      files.push({ name: rt.g.modelo === 'enfeite' ? 'guia_enfeite.txt' : 'guia_termoformagem.txt', path: guiaPath });
    } else if (isCaixaLuzLogo) {
      // Caixa de Luz — logótipo/texto: corpo (novo, paredes ocas) + frente/cores
      // (igual ao porta-chaves de imagem, ver construirPecas) + guia
      if (typeof paramsNormalizados.image_path !== 'string' || !paramsNormalizados.image_path.startsWith(`uploads/${user.id}/`)) {
        throw Object.assign(new Error('Carrega uma imagem/SVG.'), { status: 400 });
      }
      const vetorCL = await obterVetor(paramsNormalizados.image_path, paramsNormalizados);
      const { r: rCL, geo: geoCL, corpoTris, tampaTris, formaTipo, divisao } = construirCaixaLuzLogo(vetorCL, paramsNormalizados);

      // Sem divisão: um bloco "inteiro" com tudo; com divisão: um conjunto de ficheiros por bloco
      // (corpo_A1.stl, tampa_A1.stl, frente_A1…) — ver app/divisaoBlocos.js
      const blocosCL = divisao?.ativo
        ? divisao.blocos
        : [{ id: '', corpoTris, tampaTris, pecas: rCL.pecas }];
      for (const b of blocosCL) {
        const suf = b.id ? `_${b.id}` : '';
        if (b.corpoTris) {
          const corpoPath = `${base}_corpo${suf}.stl`;
          await fsp.writeFile(corpoPath, stlBinario(b.corpoTris, `corpo${suf}`));
          files.push({ name: `corpo${suf}.stl`, path: corpoPath });
        }
        if (b.tampaTris) {
          const tampaPath = `${base}_tampa${suf}.stl`;
          await fsp.writeFile(tampaPath, stlBinario(b.tampaTris, `tampa${suf}`));
          files.push({ name: `tampa${suf}.stl`, path: tampaPath });
        }
        if (!b.pecas.length) continue;
        if (rCL.parametros.modo === 'ams') {
          const partes = b.pecas.map(pc => ({ nome: pc.nome, cor: pc.cor, tri: fatiasParaTriangulos(pc.fatias) }));
          const mfPath = `${base}_frente${suf}.3mf`;
          await fsp.writeFile(mfPath, await tresMf(partes, `frente${suf}`));
          files.push({ name: `frente${suf}.3mf`, path: mfPath });
        } else {
          for (const pc of b.pecas) {
            const nomeF = (rCL.pecas.length === 1 ? 'frente' : `frente_${pc.nome.replace(/\s+/g, '_')}${pc.solta ? `_${pc.cor.slice(1)}` : ''}`) + suf;
            const p = `${base}_${nomeF}.stl`;
            await fsp.writeFile(p, stlBinario(fatiasParaTriangulos(pc.fatias), pc.nome));
            files.push({ name: `${nomeF}.stl`, path: p });
          }
        }
      }

      const guiaPath = `${base}_guia.txt`;
      await fsp.writeFile(guiaPath, guiaCaixaLuzLogo(rCL, geoCL, formaTipo, divisao), 'ascii');
      files.push({ name: 'guia_caixa_luz_logo.txt', path: guiaPath });
    } else if (isCaixaLuzNeon) {
      // Caixa de Luz — Canal de Neon: segue uma linha (nome/traço ou SVG a
      // linhas) e gera um canal em U só — sem separação de cores, sem frente.
      if (typeof paramsNormalizados.image_path !== 'string' || !paramsNormalizados.image_path.startsWith(`uploads/${user.id}/`)) {
        throw Object.assign(new Error('Carrega um SVG com linhas.'), { status: 400 });
      }
      const { data: svgData, error: svgErr } = await supabase.storage
        .from('makers_pro_stl_prod')
        .download(paramsNormalizados.image_path);
      if (svgErr || !svgData) throw new Error(`Erro ao descarregar o SVG: ${svgErr?.message}`);
      const vetorN = vetorizarLinhasSvg(Buffer.from(await svgData.arrayBuffer()));
      const resN = construirCaixaLuzNeon(vetorN, paramsNormalizados);

      // com divisão em blocos (app/divisaoBlocos.js): canal_A1.stl, canal_B1.stl, …
      for (const b of resN.divisao?.ativo ? resN.divisao.blocos : [{ id: '', tris: resN.tris }]) {
        const suf = b.id ? `_${b.id}` : '';
        const canalPath = `${base}_canal${suf}.stl`;
        await fsp.writeFile(canalPath, stlBinario(b.tris, `canal${suf}`));
        files.push({ name: `canal${suf}.stl`, path: canalPath });
      }

      const guiaPath = `${base}_guia.txt`;
      await fsp.writeFile(guiaPath, guiaCaixaLuzNeon(resN), 'ascii');
      files.push({ name: 'guia_caixa_luz_neon.txt', path: guiaPath });
    } else if (isQuadro) {
      // Imagem do cliente: caixa de sombra (seis STL), stencil (um STL por placa) ou quadro. Quadro: padrão (3MF ou STL com uma troca de cor) ou tule (STL com pausa)
      for (const f of await (isSombra ? ficheirosSombra : isStencil ? ficheirosStencil : ficheirosQuadro)(paramsNormalizados.image_path, paramsNormalizados)) {
        const p = `${base}_${f.name}`;
        await fsp.writeFile(p, f.buffer);
        files.push({ name: f.name, path: p });
      }
    } else if (isVetor) {
      const nomeBase = String(design.nome || 'porta-chaves').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'porta-chaves';
      for (const f of await gerarFicheirosVetor(paramsNormalizados.image_path, paramsNormalizados, nomeBase)) {
        const p = `${base}_${f.name}`;
        await fsp.writeFile(p, f.buffer);
        files.push({ name: f.name, path: p });
      }
    } else if (isHueforgeFamily && typeof paramsNormalizados.image_path === 'string' && paramsNormalizados.image_path.startsWith('/')) {
      // HueForge: gerar STL com JS puro (imagem já processada acima)
      const img = await Jimp.read(paramsNormalizados.image_path);
      const w = img.getWidth(), h = img.getHeight();
      const heightmap = Array.from({ length: h }, (_, r) =>
        Array.from({ length: w }, (_, c) => {
          const idx = img.getPixelIndex(c, r);
          return img.bitmap.data[idx] / 255;
        })
      );
      const familiaLower = tipo;
      // Base/relevo alinhados às camadas do slicer (mesmos valores no STL e no TXT)
      const isMarcadorDl = familiaLower === 'marcadores';
      const camadasHf = alinharCamadasHueforge({
        espBase:        Number(paramsNormalizados.espessura_base ?? (isMarcadorDl ? 0.6 : 1.0)),
        altRelevo:      Number(paramsNormalizados.altura_relevo  ?? (isMarcadorDl ? 1.5 : 2.0)),
        numCores:       Math.max(2, Math.min(6, Number(paramsNormalizados.num_cores ?? 4))),
        layerHeight:    Number(paramsNormalizados.layer_height    ?? 0.12),
        primeiraCamada: Number(paramsNormalizados.primeira_camada ?? 0.2),
      });
      let stlBuffer;
      if (familiaLower === 'marcadores' || familiaLower === 'portachaves') {
        const largura = Number(paramsNormalizados.largura ?? paramsNormalizados.largura_mm ?? (familiaLower === 'portachaves' ? 55 : 20));
        const altura  = Number(paramsNormalizados.altura  ?? paramsNormalizados.altura_mm  ?? (familiaLower === 'portachaves' ? 35 : 150));
        stlBuffer = generateBookmarkStl({
          heightmap, largura, altura,
          espBase:   familiaLower === 'portachaves' ? Number(paramsNormalizados.espessura ?? paramsNormalizados.espessura_base ?? 3.5) : camadasHf.espBase,
          altRelevo: familiaLower === 'portachaves' ? Number(paramsNormalizados.relevo    ?? paramsNormalizados.altura_relevo  ?? 1.5) : camadasHf.altRelevo,
          holeDiameter:  familiaLower === 'portachaves' ? 5 : Number(paramsNormalizados.hole_diameter ?? 4),
          holeMarginTop: familiaLower === 'portachaves' ? 4 : Number(paramsNormalizados.hole_margin_top ?? 6),
        });
      } else if (familiaLower === 'litofania') {
        stlBuffer = generateLithophaneFlatStl({ heightmap,
          largura: Number(paramsNormalizados.largura_mm ?? 150),
          altura:  Number(paramsNormalizados.altura_mm  ?? 150),
          espMax:  Number(paramsNormalizados.esp_max ?? 3.0),
          espMin:  Number(paramsNormalizados.esp_min ?? 0.6),
          moldura: Number(paramsNormalizados.moldura_mm ?? 3) });
      } else if (familiaLower === 'litofania-esfera') {
        stlBuffer = generateLithophaneSphereStl({ heightmap,
          geo:    esferaGeometria(paramsNormalizados),
          espMax: Number(paramsNormalizados.esp_max ?? 3.0),
          espMin: Number(paramsNormalizados.esp_min ?? 0.6) });
      } else if (familiaLower === 'litofania-curva') {
        stlBuffer = generateLithophaneCurvedStl({ heightmap,
          alturaMm: Number(paramsNormalizados.altura_mm ?? 150),
          raio:     Number(paramsNormalizados.raio   ?? 50),
          angulo:   Number(paramsNormalizados.angulo ?? 270),
          espMax:   Number(paramsNormalizados.esp_max ?? 3.0),
          espMin:   Number(paramsNormalizados.esp_min ?? 0.6) });
      } else {
        stlBuffer = generateHueforgeStl({
          heightmap,
          largura: Number(paramsNormalizados.largura_mm ?? 100),
          altura:  Number(paramsNormalizados.altura_mm  ?? 100),
          espBase:   camadasHf.espBase,
          altRelevo: camadasHf.altRelevo,
        });
      }
      const stlPath = `${base}.stl`;
      await fsp.writeFile(stlPath, stlBuffer);
      files.push({ name: `${design_id}.stl`, path: stlPath });

      // Litofânias: guia de impressão no ZIP
      if (familiaLower.startsWith('litofania')) {
        const litoTxt = buildLitofaniaTxt({
          curva: familiaLower === 'litofania-curva',
          esfera: familiaLower === 'litofania-esfera',
          geoEsfera: familiaLower === 'litofania-esfera' ? esferaGeometria(paramsNormalizados) : null,
          diametro: Number(paramsNormalizados.diametro_mm ?? 80),
          furoLed:  Number(paramsNormalizados.furo_led_mm ?? 40),
          larguraMm: Number(paramsNormalizados.largura_mm ?? 150),
          alturaMm:  Number(paramsNormalizados.altura_mm  ?? 150),
          espMin:    Number(paramsNormalizados.esp_min ?? 0.6),
          espMax:    Number(paramsNormalizados.esp_max ?? 3.0),
          moldura:   Number(paramsNormalizados.moldura_mm ?? 3),
          raio:      Number(paramsNormalizados.raio   ?? 50),
          angulo:    Number(paramsNormalizados.angulo ?? 270),
        });
        const litoTxtPath = `${base}_litofania.txt`;
        await fsp.writeFile(litoTxtPath, litoTxt, 'ascii');
        files.push({ name: 'guia_litofania.txt', path: litoTxtPath });
      }

      // Gerar TXT (guia de cores do HueForge) e incluir no ZIP — não se aplica às litofânias
      if (!familiaLower.startsWith('litofania')) {
      const txtContent = buildHueforgeTxt({
        numCores    : Number(paramsNormalizados.num_cores      ?? 4),
        layerHeight   : camadasHf.layerHeight,
        primeiraCamada: camadasHf.primeiraCamada,
        espessuraBase : camadasHf.espBase,
        alturaRelevo  : camadasHf.altRelevo,
        larguraMm   : Number(paramsNormalizados.largura_mm     ?? (isMarcadorDl ? 20  : 100)),
        alturaMm    : Number(paramsNormalizados.altura_mm      ?? (isMarcadorDl ? 150 : 100)),
        coresDetectadas,
      });
      const txtPath = `${base}_hueforge.txt`;
      await fsp.writeFile(txtPath, txtContent, 'ascii');
      files.push({ name: 'hueforge_cores.txt', path: txtPath });
      }
    } else if (design.generation_schema?.multicor && design.scad_template) {
      const nomeBase = String(design.nome || design_id).normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'pp3d';
      files.push(...await gerarMulticor({ design, params: paramsNormalizados, base, nomeBase }));
    } else if (isCaixa) {
      // Caixa — usa modo="corpo" e modo="tampa"
      const caixaPath = `${base}_caixa.stl`;
      await gerarSTL({
        scadTemplate: design.scad_template,
        params: { ...paramsNormalizados, modo: 'corpo' },
        outFile: caixaPath,
      });
      files.push({ name: 'caixa.stl', path: caixaPath });
      console.log('✅ Caixa gerada:', fs.existsSync(caixaPath));

      if (params.tem_tampa) {
        const tampaPath = `${base}_tampa.stl`;
        await gerarSTL({
          scadTemplate: design.scad_template,
          params: { ...paramsNormalizados, modo: 'tampa' },
          outFile: tampaPath,
        });
        files.push({ name: 'tampa.stl', path: tampaPath });
        console.log('✅ Tampa gerada:', fs.existsSync(tampaPath));
      }
    } else if (isCaixaLuz) {
      // Caixa de Luz com letra inicial — 3 partes: base LED, tampa difusora, letras do nome
      const basePath = `${base}_base.stl`;
      await gerarSTL({ scadTemplate: design.scad_template, params: { ...paramsNormalizados, modo: 'corpo' }, outFile: basePath });
      files.push({ name: 'base_led.stl', path: basePath });

      const tampaPath = `${base}_tampa.stl`;
      await gerarSTL({ scadTemplate: design.scad_template, params: { ...paramsNormalizados, modo: 'tampa' }, outFile: tampaPath });
      files.push({ name: 'tampa_difusora.stl', path: tampaPath });

      const nomePath = `${base}_nome.stl`;
      await gerarSTL({ scadTemplate: design.scad_template, params: { ...paramsNormalizados, modo: 'nome' }, outFile: nomePath });
      files.push({ name: 'letras_nome.stl', path: nomePath });

    } else if (isLetras) {
      const letraPath = `${base}_letra.stl`;
      await gerarSTL({
        scadTemplate: design.scad_template,
        params: { ...paramsNormalizados, modo: 'corpo' },
        outFile: letraPath,
      });
      files.push({ name: 'letra_inicial.stl', path: letraPath });

      const nomePath = `${base}_nome.stl`;
      await gerarSTL({
        scadTemplate: design.scad_template,
        params: { ...paramsNormalizados, modo: 'tampa' },
        outFile: nomePath,
      });
      files.push({ name: 'nome_decorativo.stl', path: nomePath });

      // Tampa traseira (fecha a caixa de luz) — só se o produto a pedir.
      if (paramsNormalizados.tem_traseira === true || paramsNormalizados.tem_traseira === 1) {
        const trasPath = `${base}_traseira.stl`;
        await gerarSTL({
          scadTemplate: design.scad_template,
          params: { ...paramsNormalizados, modo: 'traseira' },
          outFile: trasPath,
        });
        files.push({ name: 'tampa_traseira.stl', path: trasPath });
      }
    } else if (Array.isArray(design.generation_schema?.ficheiros) && design.generation_schema.ficheiros.length && design.scad_template) {
      // Várias peças em ficheiros separados (p.ex. suporte + parafusos) → ZIP
      files.push(...await gerarFicheirosSeparados({ design, params: paramsNormalizados, base, lista: design.generation_schema.ficheiros }));
    } else {
      // Pet-tags e outros — gera diretamente sem modo
      const stlPath = `${base}.stl`;
      await gerarSTL({
        scadTemplate: design.scad_template,
        params: paramsNormalizados,
        outFile: stlPath,
      });
      files.push({ name: `${design_id}.stl`, path: stlPath });
      console.log('✅ STL gerado:', fs.existsSync(stlPath));
    }

    // Marca nos STL: cada STL escolhido passa a 3MF (peça + marca noutra cor). Os 3MF já a
    // levaram dentro de tresMf (app/ficheiros3d.js).
    if (ctxMarca) {
      for (const f of files) {
        if (!/\.stl$/i.test(f.name) || !ctxMarca.aplica(f.name)) continue;
        const nomeF = f.name.replace(/\.stl$/i, '');
        const r = await marcarPartes([{ nome: nomeF, cor: '#F5F5F5', tri: lerStl(await fsp.readFile(f.path)) }], { cor: ctxMarca.cor, nome: nomeF, alvo: ctxMarca.alvo });
        if (!r.ok) { ctxMarca.avisos.push(r.aviso); continue; }
        ctxMarca.info.push(r.info);
        const p3 = f.path.replace(/\.stl$/i, '') + '_marca.3mf';
        await fsp.writeFile(p3, await marcaCtx.run(null, () => tresMf(r.partes, nomeF)));
        f.path = p3; f.name = `${nomeF}.3mf`;
      }
      const leia = [
        'pp3d.pt — marca "Made by PP3D"', '',
        ...ctxMarca.info.map(l => `  ✓ ${l}`),
        ...ctxMarca.avisos.map(l => `  ! ${l}`),
        ...(ctxMarca.info.length + ctxMarca.avisos.length ? [] : ['  Nenhum ficheiro deste produto corresponde aos ficheiros escolhidos para a marca.']),
        '',
        'A marca fica na face de baixo (a que assenta na mesa), à face, com 0,6 mm de fundo,',
        'numa parte própria do 3MF ("Marca PP3D"): no slicer atribui-lhe o filamento da cor da marca.',
        '',
      ].join('\r\n');
      const leiaPath = `${base}_marca.txt`;
      await fsp.writeFile(leiaPath, leia, 'utf8');
      files.push({ name: 'LEIA-ME_marca.txt', path: leiaPath });
    }

    // Incrementar contador de downloads do utilizador
    // Consumir primeiro os downloads comprados; só depois a quota mensal
    if (temComprados) {
      await supabase
        .from('prod_perfis')
        .update({ downloads_comprados: perfil.downloads_comprados - 1 })
        .eq('id', user.id);
    } else {
      await supabase
        .from('prod_perfis')
        .update({ downloads_mes: perfil.downloads_mes + 1 })
        .eq('id', user.id);
    }

    // Incrementar total_downloads no design
    const { error: rpcError } = await supabase.rpc('increment_downloads', { design_id });
    if (rpcError) {
      console.error('Erro ao incrementar downloads:', JSON.stringify(rpcError));
    } else {
      console.log('✅ total_downloads incrementado');
    }

    // Contar downloads anteriores para nome único
    const { count: downloadCount } = await supabase
      .from('prod_user_assets')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('design_id', design_id);

    const numeroDownload = (downloadCount ?? 0) + 1;
    const nomeUnico = `${design.nome} — Download #${numeroDownload}`;

    // Upload para Storage
    // ficheiros grandes (litofânias/HueForge ~36 MB) vão em ZIP: ~5× menos para enviar e guardar
    const isZip = files.length > 1 || files.some(f => fs.statSync(f.path).size > 5e6);
    const timestamp = `${Date.now()}`; // milissegundos — sempre único
    const extUnico = (files[0]?.name.split('.').pop() || 'stl').toLowerCase();
    const MIME = { stl: 'model/stl', '3mf': 'model/3mf' };
    const fileName = isZip
      ? `${design_id}_${timestamp}.zip`
      : `${design_id}_${timestamp}.${extUnico}`;
    const storagePath = `${user.id}/${fileName}`;

    let fileUrl = null;

    if (isZip) {
      // Criar ZIP em disco para upload
      const zipPath = `${base}_upload.zip`;
      await new Promise((resolve, reject) => {
        const output = fs.createWriteStream(zipPath);
        // nível 6: mesmo tamanho que o 9 em STL, ~5× mais rápido (Render Free = 0,1 CPU)
        const arc = archiver('zip', { zlib: { level: 6 } });
        arc.pipe(output);
        files.forEach(f => arc.file(f.path, { name: f.name }));
        arc.finalize();
        output.on('close', resolve);
        arc.on('error', reject);
      });
      console.log('✅ ZIP para upload criado:', fs.existsSync(zipPath), fs.statSync(zipPath).size, 'bytes');
      fileUrl = await uploadToStorage(zipPath, storagePath, 'application/zip');
      // o mesmo ZIP segue para o browser (antes era comprimido uma 2.ª vez)
      files.zipPronto = zipPath;
    } else {
      fileUrl = await uploadToStorage(files[0].path, storagePath, MIME[extUnico] ?? 'application/octet-stream');
    }

    console.log('fileUrl:', fileUrl ? 'gerado' : 'null');

    // Guardar em prod_user_assets com nome único
    const { error: assetError } = await supabase
      .from('prod_user_assets')
      .insert({
        user_id: user.id,
        design_id: design_id,
        nome_personalizado: nomeUnico,
        stl_url: fileUrl,
        scad_vault_path: storagePath,
        last_rendered_at: new Date().toISOString(),
        is_archived: false,
      });

    if (assetError) {
      console.error('Erro ao guardar asset:', JSON.stringify(assetError));
    } else {
      console.log('✅ Asset guardado:', nomeUnico);
    }

    // Registar em prod_downloads_log
    const { error: logError } = await supabase.from('prod_downloads_log').insert({
      email: user.email,
      file_url: fileUrl,
      shape_type: design_id,
      custom_name: nomeUnico,
    });
    if (logError) console.error('Erro ao registar log:', JSON.stringify(logError));

    // ── Enviar ao browser ──
    if (!isZip) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${files[0].name}"`);
      const stream = fs.createReadStream(files[0].path);
      stream.pipe(res);
      res.on('finish', () => { cleanupFiles(files); tempImageFiles.forEach(f => fsp.unlink(f).catch(() => {})); const txtTmp = `${base}_hueforge.txt`; fsp.unlink(txtTmp).catch(() => {}); });
      return;
    }

    // ZIP para o browser: o mesmo que foi guardado no Storage
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${isVetor ? 'porta-chaves' : design_id}.zip"`);
    const zipPronto = files.zipPronto;
    fs.createReadStream(zipPronto).pipe(res);
    res.on('finish', () => { fs.unlink(zipPronto, () => {}); cleanupFiles(files); tempImageFiles.forEach(f => fsp.unlink(f).catch(() => {})); const txtTmp = `${base}_hueforge.txt`; fsp.unlink(txtTmp).catch(() => {}); });

  } catch (err) {
    console.error('DOWNLOAD_FAILED', err);
    // Erros de validação (ex.: "carrega uma imagem", forma vazia depois de
    // recortar a parede…) já têm .status e uma mensagem útil — mostra-a ao
    // utilizador em vez do genérico DOWNLOAD_FAILED. Erros inesperados
    // (bugs, falhas de rede) continuam só a aparecer na consola do servidor.
    if (err?.status && err.status < 500 && err.message) {
      res.status(err.status).send(err.message);
    } else {
      res.status(500).send('DOWNLOAD_FAILED');
    }
  }
}
