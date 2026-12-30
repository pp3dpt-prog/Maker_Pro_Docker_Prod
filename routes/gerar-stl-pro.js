/**
 * POST /gerar-stl-pro
 *
 * Gera um STL a partir de um design SCAD com parâmetros.
 * Suporta produtos normais (texto, sliders) e produtos com imagem (portachaves, HueForge).
 * Para HueForge devolve também txtUrl com o guia de mudança de filamento.
 */

import { parteAtiva } from '../lib/partes.js';
import { tipoDesign } from '../lib/tipoDesign.js';
import { GERADORES_ILUMINARIA, gerarIluminaria } from '../app/iluminarias.js';
import { GERADORES_BORDADO } from '../app/bordadoContas.js';
import { stlBordado } from '../app/bordadoFicheiros.js';
import fs   from 'fs';
import fsp  from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { spawn }       from 'child_process';
import { v4 as uuid }  from 'uuid';
import { createClient } from '@supabase/supabase-js';
import { fileURLToPath } from 'url';
import { dirname }       from 'path';
import { aplicarAjusteTexto } from '../lib/textFit.js';
import { aplicarLogo } from '../lib/logo.js';
import { aplicarBaseFechada } from '../lib/baseFechada.js';
import { temLicencaComercial } from '../lib/licenca.js';
import { scadVars } from '../lib/scad.js';
import { lerStl, stlBinario } from '../app/ficheiros3d.js';
import { GERADOR_RODAS, gerarRodas, rodasNaMesa } from '../app/rodasDentadas.js';

// Jimp é CommonJS — compatível com ESM em Node 20
import Jimp from 'jimp';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);

// ──────────────────────────────────────────────
// Constantes
// ──────────────────────────────────────────────
const OPENSCAD_BIN        = process.env.OPENSCAD_BIN || 'openscad';
const OPENSCAD_TIMEOUT_MS = Number(process.env.OPENSCAD_TIMEOUT_MS || '120000');
const SIGNED_URL_TTL      = Number(process.env.SIGNED_URL_TTL_SECONDS || '3600');
const BUCKET              = process.env.STORAGE_BUCKET || 'makers_pro_stl_prod';
const STL_FOLDER          = 'users';
const IMG_FOLDER          = 'Images';
const DESIGNS_TABLE       = process.env.DESIGNS_TABLE || 'prod_designs';
const MAX_PARAM_LEN       = 64;
const MAX_PATH_LEN        = 500;
const SAFE_KEY_RE         = /^[A-Za-z_][A-Za-z0-9_]*$/;

const TMP_DIR = path.join(process.cwd(), 'temp');
if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });

// ──────────────────────────────────────────────
// Supabase (service role — acesso total)
// ──────────────────────────────────────────────
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────
function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function stableJson(obj) {
  const sorted = {};
  for (const k of Object.keys(obj).sort()) sorted[k] = obj[k];
  return JSON.stringify(sorted);
}

async function getUser(req) {
  const auth  = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    const e = new Error('Authorization Bearer obrigatório.');
    e.status = 401;
    throw e;
  }
  const { data, error } = await supabase.auth.getUser(match[1]);
  if (error || !data?.user) {
    const e = new Error('Token inválido ou expirado.');
    e.status = 401;
    throw e;
  }
  return data.user;
}

/**
 * Valida e limpa os parâmetros recebidos do frontend.
 * Trata image_path separadamente (pode ser longo).
 */
function sanitizeParams(raw) {
  const out = {};

  for (const [key, val] of Object.entries(raw || {})) {
    if (key === 'id' || key === 'user_id' || key === 'mode') continue;
    if (!SAFE_KEY_RE.test(key)) {
      const e = new Error(`Parâmetro inválido: "${key}"`);
      e.status = 400;
      throw e;
    }

    if (key === 'image_path') {
      // Caminho do Storage — validação própria
      if (val === null || val === undefined || val === '') continue; // imagem não enviada
      if (typeof val !== 'string' || val.length > MAX_PATH_LEN) {
        const e = new Error('image_path inválido.');
        e.status = 400;
        throw e;
      }
      // Só aceita caminhos dentro de "uploads/"
      if (!val.startsWith('uploads/') && !val.startsWith('Images/')) {
        const e = new Error('image_path deve começar com "uploads/" ou "Images/".');
        e.status = 400;
        throw e;
      }
      out[key] = val;
      continue;
    }

    // Caminhos de imagens do próprio utilizador noutros parâmetros (p.ex. o logótipo,
    // generation_schema.logo) passam do limite de 64; o dono é validado em aplicarLogo.
    if (typeof val === 'string' && val.startsWith('uploads/') && val.length <= MAX_PATH_LEN && !val.includes('..')) {
      out[key] = val;
      continue;
    }

    if (typeof val === 'string') {
      if (val.length > MAX_PARAM_LEN) {
        const e = new Error(`Valor demasiado longo em "${key}" (max ${MAX_PARAM_LEN})`);
        e.status = 400;
        throw e;
      }
      out[key] = val.replace(/\r/g, '').replace(/\n/g, ' ');
    } else if (typeof val === 'number') {
      if (!Number.isFinite(val)) {
        const e = new Error(`Número inválido em "${key}"`);
        e.status = 400;
        throw e;
      }
      out[key] = val;
    } else if (typeof val === 'boolean') {
      out[key] = val ? 1 : 0;
    } else if (val === null) {
      // ignorar nulls
    } else {
      const e = new Error(`Tipo inválido em "${key}"`);
      e.status = 400;
      throw e;
    }
  }

  // Aliases de compatibilidade
  if (out.texto    && !out.nome) out.nome      = out.texto;
  if (out.Nome     && !out.nome) out.nome      = out.Nome;
  if (out.nome_pet && !out.nome) out.nome      = out.nome_pet;
  if (out.tamanho  && !out.fontSize) out.fontSize = out.tamanho;

  // Font mapping: nome abreviado → nome completo OpenSCAD
  const FONT_MAP = {
    Aladin: 'Aladin', Amarante: 'Amarante', Benne: 'Benne', Baloo2: 'Baloo 2',
    Sacramento: 'Sacramento', Pacifico: 'Pacifico', Lobster: 'Lobster',
    Arial: 'Arial', Liberation: 'Liberation Sans',
  };
  if (out.fonte && FONT_MAP[out.fonte]) out.fonte = FONT_MAP[out.fonte];

  return out;
}

/** Escreve os params como variáveis SCAD.
 *
 * Os parâmetros do utilizador são injetados DEPOIS do template para garantir
 * "last wins" do OpenSCAD — caso contrário, linhas do tipo
 *   `nome = is_undef(nome) ? "Nome" : nome;`
 * no template ficam como última definição e o valor injetado é ignorado.
 */
function buildScadContent(params, templateText, qualityFn) {
  const vars = Object.entries(params)
    .map(([k, v]) => {
      if (typeof v === 'string') return `${k} = "${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}";`;
      // listas (larguras das letras do nome flexível, pontos do logótipo): `${v}` daria "1,2,3"
      if (Array.isArray(v)) return scadVars({ [k]: v });
      return `${k} = ${v};`;
    })
    .join('\n');

  return `// Qualidade de renderização
quality_fn = ${qualityFn};
$fn = quality_fn;

// Template do produto
${templateText}

// Parâmetros do utilizador (sobrepõem os defaults do template — last wins no OpenSCAD)
${vars}
`.trim();
}

/** Descarrega um ficheiro do Supabase Storage para disco local. */
async function downloadFromStorage(bucket, storagePath, localPath) {
  const { data, error } = await supabase.storage.from(bucket).download(storagePath);
  if (error || !data) {
    const e = new Error(`Erro ao descarregar imagem: ${error?.message || 'sem dados'}`);
    e.status = 400;
    throw e;
  }
  await fsp.writeFile(localPath, Buffer.from(await data.arrayBuffer()));
}

/** Redimensiona e converte para escala de cinza (para portachaves, etc.). */
async function prepareImage(inputPath, outputPath, maxPx = 150) {
  const img = await Jimp.read(inputPath);
  if (img.getWidth() > maxPx || img.getHeight() > maxPx) {
    img.getWidth() >= img.getHeight()
      ? img.resize(maxPx, Jimp.AUTO)
      : img.resize(Jimp.AUTO, maxPx);
  }
  img.grayscale();
  await img.writeAsync(outputPath);
  return { width: img.getWidth(), height: img.getHeight() };
}

/** Quantiza para N níveis de cinza (HueForge). */
async function quantizeImage(inputPath, outputPath, numCores) {
  const n   = Math.max(2, Math.min(6, numCores));
  const img = await Jimp.read(inputPath);
  img.grayscale();
  img.scan(0, 0, img.getWidth(), img.getHeight(), function (x, y, idx) {
    const gray       = this.bitmap.data[idx];
    const level      = Math.min(Math.floor(gray / 256 * n), n - 1);
    const quantized  = n === 1 ? 0 : Math.round(level / (n - 1) * 255);
    this.bitmap.data[idx]     = quantized;
    this.bitmap.data[idx + 1] = quantized;
    this.bitmap.data[idx + 2] = quantized;
  });
  await img.writeAsync(outputPath);
  return { width: img.getWidth(), height: img.getHeight() };
}

/** Gera o guia TXT de mudança de filamento para HueForge. */
export function buildHueforgeTxt({ numCores, layerHeight, primeiraCamada, espessuraBase, alturaRelevo, larguraMm, alturaMm, coresDetectadas }) {
  // coresDetectadas: array opcional de hex (#rrggbb), ordenado do mais escuro
  // ao mais claro (mesma ordem das camadas) — vem do k-means em modo_cor.
  // Sem isto (modo P&B), o guia fica genérico como antes.
  const cor = (i) => coresDetectadas?.[i - 1] ? `  [${coresDetectadas[i - 1]}]` : '';

  const lh = layerHeight;
  // 1.ª camada do slicer (Bambu/Orca: 0.2 mm por defeito). Sem valor assume-se
  // igual às restantes (comportamento antigo).
  const fl = Number(primeiraCamada) > 0 ? Number(primeiraCamada) : lh;
  // Geometria (hueforge-stl.js): altura = base + fração × relevo, com a fração
  // dividida em (numCores−1) bandas iguais. A cor 1 é a base; a cor i (i ≥ 2)
  // começa no início da banda i−2, ou seja a  base + (i−2) × relevo/(numCores−1).
  // Quem chama deve passar base/relevo já alinhados com alinharCamadasHueforge()
  // para que cada troca caia exatamente no topo de uma camada.
  const niveis      = Math.max(1, numCores - 1);
  const bandaMm     = alturaRelevo / niveis;
  const camadasBand = bandaMm / lh;
  const total       = espessuraBase + alturaRelevo;
  // Camada k (1 = primeira) tem o topo em  fl + (k−1)·lh  → é esse Z que o slicer mostra
  const camadaComTopo = (z) => Math.max(1, Math.round((z - fl) / lh) + 1);
  const totalLayers   = camadaComTopo(total);
  const fmt = (v) => v.toFixed(2);
  const sep = '='.repeat(49);

  const L = [
    sep,
    '  HUEFORGE - Guia de Mudanca de Filamento',
    sep,
    '',
    `  Dimensoes       : ${larguraMm} mm x ${alturaMm} mm`,
    `  Altura de camada: ${lh} mm  (1.a camada: ${fl} mm)`,
    `  Numero de cores : ${numCores}`,
    `  Espessura base  : ${fmt(espessuraBase)} mm`,
    `  Altura do relevo: ${fmt(alturaRelevo)} mm`,
    `  Altura total    : ${fmt(total)} mm  (${totalLayers} camadas)`,
    '',
    sep,
    '',
    `  COR 1  (mais escura - carrega antes de iniciar)${cor(1)}`,
    `    -> Base: camadas 1 a ${camadaComTopo(espessuraBase)} (0 a ${fmt(espessuraBase)} mm)`,
    '',
  ];

  for (let i = 2; i <= numCores; i++) {
    const z0 = espessuraBase + (i - 2) * bandaMm;   // topo da última camada da cor anterior
    const z1 = espessuraBase + (i - 1) * bandaMm;
    const camada = camadaComTopo(z0) + 1;            // primeira camada da cor nova
    L.push(`  COR ${i}${i === numCores ? '  (mais clara)' : ''}${cor(i)}`);
    L.push(`    -> Pausa ANTES da camada ${camada}  (Z = ${fmt(z0 + lh)} mm no slicer)`);
    L.push(`       = depois de terminar a camada ${camada - 1} (Z = ${fmt(z0)} mm)`);
    L.push(i < numCores
      ? `    -> Imprime as camadas ${camada} a ${camadaComTopo(z1)} (ate ${fmt(z1)} mm)`
      : `    -> Imprime ate ao fim (camada ${camadaComTopo(z1)}, ${fmt(z1)} mm)`);
    L.push('');
  }

  const layersPerClr = Math.floor(camadasBand);
  const RECOMENDADA_LH = 0.12;
  L.push(sep);
  L.push('');
  L.push('  DEFINICOES ACONSELHADAS:');
  L.push(`  * Altura de camada: ${RECOMENDADA_LH}mm dá o melhor equilíbrio detalhe/tempo.`);
  if (Math.abs(lh - RECOMENDADA_LH) > 0.001) {
    L.push(`    (este ficheiro foi calculado para ${lh}mm — ajusta o slicer para bater certo)`);
  }
  L.push('  * Filamento opaco normal chega — as cores aqui sao bandas solidas,');
  L.push('    nao e preciso filamento translucido/calibrado como no HueForge classico.');
  L.push('  * Infill 100% (ou perimetros suficientes p/ preencher a peca toda),');
  L.push('    e uma peca fina do inicio ao fim, infill esparso cria falhas visiveis.');
  if (layersPerClr < 4) {
    L.push(`  * AVISO: cada banda de cor tem so ~${layersPerClr} camadas — fica pouco nitida.`);
    L.push('    Sobe a altura do relevo ou reduz o numero de cores para bandas mais grossas.');
  }
  L.push('');
  L.push(sep);
  L.push('');
  L.push('  DICAS:');
  L.push('  * Usa "Pause at Layer" no Bambu Studio / Orca / PrusaSlicer, ou M600.');
  L.push('  * Cor 1 = mais escura  |  Cor N = mais clara.');
  L.push(`  * Confirma no slicer: altura de camada ${lh} mm e 1.a camada ${fl} mm.`);
  L.push('    Se forem outras, os numeros das camadas deixam de bater certo.');
  L.push('');
  L.push(sep);

  return L.join('\r\n');
}

/** Guia de mudança de cor para porta-chaves com nome multicor. */
function buildColorChangeTxt({ nome, numCores, layerHeight, espCor1, espCor2, espCor3 }) {
  const lh = layerHeight;
  const l1 = Math.ceil(espCor1 / lh);
  const l2 = Math.ceil(espCor2 / lh);
  const l3 = Math.ceil(espCor3 / lh);

  const L = [
    `=== Porta-chaves "${nome}" — Guia de Mudança de Cor ===`,
    '',
    `Altura de camada : ${lh} mm`,
    `Número de cores  : ${numCores}`,
    '',
    '─────────────────────────────────────────────────',
    '',
    'COR 1  (base / cloud exterior — carrega antes de iniciar)',
    `  → Camadas 1 até ${l1}   (0 mm → ${espCor1} mm)`,
    '',
  ];

  if (numCores >= 2) {
    const inicio2 = l1 + 1;
    const fim2    = l1 + l2;
    L.push(`COR 2  (${numCores === 2 ? 'texto' : 'borda intermédia'})`);
    L.push(`  → Para na camada ${inicio2}   (altura ≈ ${espCor1} mm)`);
    L.push('  → Troca o filamento para a Cor 2 e retoma');
    L.push(`  → Camadas ${inicio2} até ${fim2}   (${espCor1} mm → ${(espCor1 + espCor2).toFixed(1)} mm)`);
    L.push('');
  }

  if (numCores >= 3) {
    const inicio3 = l1 + l2 + 1;
    const fim3    = l1 + l2 + l3;
    const z3      = (espCor1 + espCor2).toFixed(1);
    const z3end   = (espCor1 + espCor2 + espCor3).toFixed(1);
    L.push('COR 3  (texto — camada final)');
    L.push(`  → Para na camada ${inicio3}   (altura ≈ ${z3} mm)`);
    L.push('  → Troca o filamento para a Cor 3 e retoma');
    L.push(`  → Camadas ${inicio3} até ${fim3}   (${z3} mm → ${z3end} mm)`);
    L.push('');
  }

  L.push('─────────────────────────────────────────────────');
  L.push('');
  L.push('DICAS:');
  L.push('  • Usa "Color Change" / "Pause at Layer" (Bambu Studio, Orca, PrusaSlicer) ou M600.');
  L.push('  • As camadas podem variar ±1 conforme o slicer.');
  L.push('  • Purga bem o filamento antigo antes de retomar.');

  return L.join('\n');
}

/** Upload para Supabase Storage. Devolve URL assinada ou null. */
async function uploadFile(bucket, storagePath, buffer, mimeType) {
  const { error } = await supabase.storage
    .from(bucket)
    .upload(storagePath, buffer, { contentType: mimeType, upsert: true });

  if (error) {
    console.error('Erro no upload:', error.message);
    return null;
  }

  const { data } = await supabase.storage
    .from(bucket)
    .createSignedUrl(storagePath, SIGNED_URL_TTL);

  return data?.signedUrl ?? null;
}

/** Verifica se um ficheiro já existe no Storage. */
async function fileExists(bucket, folder, filename) {
  const { data } = await supabase.storage
    .from(bucket)
    .list(folder, { search: filename, limit: 1 });
  return Array.isArray(data) && data.some(f => f.name === filename);
}

// ──────────────────────────────────────────────
// Handler principal
// ──────────────────────────────────────────────
export async function gerarStlPro(req, res) {
  const tempFiles = [];

  try {
    // 1. Auth
    const user = await getUser(req);

    // 2. Body
    const { id: produtoId, mode, ...rest } = req.body || {};
    if (!produtoId) {
      return res.status(400).json({ error: 'id (produtoId) é obrigatório.' });
    }

    // 3. Params
    const params = sanitizeParams(rest);

    // 4. Design
    const { data: design, error: dErr } = await supabase
      .from(DESIGNS_TABLE)
      .select('id, familia, scad_template, generation_schema, qualidade_preview, qualidade_final, requer_licenca_comercial')
      .eq('id', String(produtoId))
      .maybeSingle();

    if (dErr || !design) {
      return res.status(404).json({ error: 'Design não encontrado.' });
    }

    // Exclusivos com licença comercial: a pré-visualização é livre, o ficheiro final não (lib/licenca.js)
    if (design.requer_licenca_comercial && String(mode || 'preview').toLowerCase() !== 'preview'
        && !(await temLicencaComercial(supabase, user.id))) {
      return res.status(403).json({ error: 'Este modelo é exclusivo para makers com licença comercial.' });
    }

    // ── Iluminárias (gerador JS, sem template OpenSCAD) ─────────────────
    if (GERADORES_ILUMINARIA.includes(tipoDesign(design))) {
      const modo = String(mode || 'preview').toLowerCase() === 'preview' ? 'preview' : 'final';
      const { stl } = gerarIluminaria(tipoDesign(design), params, { final: modo === 'final' });
      const hash = sha256(`${produtoId}|ilum-v1|${stableJson(params)}|${modo}`);
      const storagePath = `${STL_FOLDER}/${user.id}/${modo}/${produtoId}_${hash}.stl`;
      const url = await uploadFile(BUCKET, storagePath, stl, 'model/stl');
      if (!url) return res.status(500).json({ error: 'Erro no upload do STL.' });
      return res.json({ success: true, url, cached: false, mode: modo });
    }

    // ── Ponto cruz e contas com letras (gerador JS, sem template OpenSCAD) ──
    if (GERADORES_BORDADO.includes(tipoDesign(design))) {
      const modo = String(mode || 'preview').toLowerCase() === 'preview' ? 'preview' : 'final';
      const stl = stlBordado(tipoDesign(design), params, { final: modo === 'final' });
      const hash = sha256(`${produtoId}|bordado-v1|${stableJson(params)}|${modo}`);
      const storagePath = `${STL_FOLDER}/${user.id}/${modo}/${produtoId}_${hash}.stl`;
      const url = await uploadFile(BUCKET, storagePath, stl, 'model/stl');
      if (!url) return res.status(500).json({ error: 'Erro no upload do STL.' });
      return res.json({ success: true, url, cached: false, mode: modo });
    }

    // ── Rodas dentadas (gerador JS): todas as peças na mesa ─────────────
    if (tipoDesign(design) === GERADOR_RODAS) {
      const modo = String(mode || 'preview').toLowerCase() === 'preview' ? 'preview' : 'final';
      const stl = stlBinario(rodasNaMesa(gerarRodas(params)), 'rodas');
      const hash = sha256(`${produtoId}|rodas-v1|${stableJson(params)}|${modo}`);
      const url = await uploadFile(BUCKET, `${STL_FOLDER}/${user.id}/${modo}/${produtoId}_${hash}.stl`, stl, 'model/stl');
      if (!url) return res.status(500).json({ error: 'Erro no upload do STL.' });
      return res.json({ success: true, url, cached: false, mode: modo });
    }

    const templateText = String(design.scad_template || '').trim();
    if (!templateText) {
      return res.status(500).json({ error: 'Design sem scad_template definido.' });
    }

    // Factores esc_* de ajuste do texto à largura útil (só designs com
    // generation_schema.ajuste_texto; os restantes não são afectados).
    // Tem de correr antes do hash, para a cache distinguir os valores.
    aplicarAjusteTexto(design.generation_schema, params);
    // Logótipo (generation_schema.logo): silhueta em mm; o caminho tem de ser do utilizador
    await aplicarLogo(design.generation_schema, params, user.id);
    // "Fundo todo fechado": silhueta cheia da imagem para a base (lib/baseFechada.js)
    aplicarBaseFechada(design.generation_schema, params);

    const renderMode = String(mode || 'preview').toLowerCase() === 'preview' ? 'preview' : 'final';
    const qualityFn  = renderMode === 'preview'
      ? (design.qualidade_preview || 24)
      : (design.qualidade_final   || 100);

    const familia       = tipoDesign(design);   // engine ou família (lib/tipoDesign.js)
    const isHueforge    = familia === 'hueforge';
    const isMulticor    = familia === 'portachaves_nome_multicor';
    const isImageBased  = typeof params.image_path === 'string' && params.image_path.length > 0;
    const needsTxt      = isHueforge || isMulticor;

    // ── 5. Processar imagem (se existir) ─────────────────────────────────
    if (isImageBased) {
      const uid      = uuid();
      const rawPath  = path.join(TMP_DIR, `img_raw_${uid}.png`);
      const procPath = path.join(TMP_DIR, `img_proc_${uid}.png`);
      tempFiles.push(rawPath, procPath);

      await downloadFromStorage(BUCKET, params.image_path, rawPath);

      // Preview usa imagem menor para OpenSCAD surface() ser mais rápido
      const maxPxHueforge = renderMode === 'preview' ? 60 : 200;

      let imgInfo;
      if (isHueforge) {
        const numCores = Number(params.num_cores ?? 4);
        await prepareImage(rawPath, rawPath, maxPxHueforge);
        imgInfo = await quantizeImage(rawPath, procPath, numCores);
      } else {
        imgInfo = await prepareImage(rawPath, procPath, 150);
      }

      // Substitui o path do Storage pelo caminho local processado
      params.image_path = procPath;
      params.image_w    = imgInfo.width;
      params.image_h    = imgInfo.height;
    }

    // ── 6. Hash para cache ────────────────────────────────────────────────
    const hashParams = { ...params };
    if (isImageBased) delete hashParams.image_path; // path local muda por sessão
    // Adiciona hash do conteúdo do ficheiro processado para o cache ser correto
    if (isImageBased && params.image_path) {
      try {
        const buf = await fsp.readFile(params.image_path);
        hashParams._img_hash = sha256(buf.subarray(0, 2048).toString('base64'));
      } catch (_) {}
    }

    // Substituir path hardcoded legado pelo image_path injectado
    let fixedTemplate = templateText;
    if (isImageBased && params.image_path) {
      fixedTemplate = fixedTemplate.replace(/import\s*\(\s*['"]\/app\/temp\/input\.svg['"]\s*\)/g, `import(image_path)`);
    }
    const scadContent  = buildScadContent(params, fixedTemplate, qualityFn);
    const templateHash = sha256(scadContent);
    const paramsHash   = sha256(`${produtoId}|${templateHash}|${stableJson(hashParams)}|${renderMode}`);
    const stlFilename  = `${produtoId}_${paramsHash}.stl`;
    const folder       = `${STL_FOLDER}/${user.id}/${renderMode}`;
    const stlStorage   = `${folder}/${stlFilename}`;

    // ── 7. Cache hit? ────────────────────────────────────────────────────
    const cached = await fileExists(BUCKET, folder, stlFilename);
    if (cached) {
      const { data: urlData } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(stlStorage, SIGNED_URL_TTL);

      const response = { success: true, url: urlData?.signedUrl, cached: true, mode: renderMode };

      if (needsTxt) {
        const txtFilename = `${produtoId}_${paramsHash}.txt`;
        if (await fileExists(BUCKET, folder, txtFilename)) {
          const { data: td } = await supabase.storage
            .from(BUCKET)
            .createSignedUrl(`${folder}/${txtFilename}`, SIGNED_URL_TTL);
          response.txtUrl = td?.signedUrl;
        }
      }

      return res.json(response);
    }

    // ── 8. Gerar SCAD + STL ──────────────────────────────────────────────
    const jobId    = uuid();
    const scadPath = path.join(TMP_DIR, `${jobId}.scad`);
    const stlPath  = path.join(TMP_DIR, `${jobId}.stl`);
    tempFiles.push(scadPath, stlPath);

    // generation_schema.preview_por_partes (modelos multicor com peças embutidas, p.ex. o suporte
    // de telemóvel personalizado): o modo "tudo" obriga o OpenSCAD a unir corpo + enchimentos +
    // parafusos (o CGAL demora minutos com imagens, rentes às paredes do rebaixo). Para ver no
    // browser não é preciso unir: gera cada peça (os mesmos modos do 3MF) e junta os triângulos.
    const cfgMc = design.generation_schema?.multicor;
    const pecasPreview = design.generation_schema?.preview_por_partes && Array.isArray(cfgMc?.partes)
      ? [...cfgMc.partes.filter((p, i) => i === 0 || parteAtiva(p, params)).map(p => ({ modo: p.modo })),
         ...(Array.isArray(cfgMc.ficheiros_extra) ? cfgMc.ficheiros_extra.filter(f => parteAtiva(f, params)).map(f => f.params || {}) : [])]
      : null;

    if (pecasPreview) {
      const correr = async (extra, i) => {
        const sp = path.join(TMP_DIR, `${jobId}_${i}.scad`), op = path.join(TMP_DIR, `${jobId}_${i}.stl`);
        tempFiles.push(sp, op);
        await fsp.writeFile(sp, buildScadContent({ ...params, ...extra }, fixedTemplate, qualityFn), 'utf8');
        const c = spawn(OPENSCAD_BIN, ['-o', op, sp], { stdio: ['ignore', 'ignore', 'pipe'] });
        let err = '';
        c.stderr.on('data', (d) => { err += d.toString().slice(0, 4000); });
        const t = setTimeout(() => c.kill('SIGKILL'), OPENSCAD_TIMEOUT_MS);
        const code = await new Promise((resolve) => c.on('close', resolve));
        clearTimeout(t);
        if (code !== 0 || !fs.existsSync(op)) {
          if (i === 0) throw Object.assign(new Error(err || 'OpenSCAD falhou'), { scad: true });
          return [];                      // peça vazia (p.ex. sem texto no lábio)
        }
        return lerStl(await fsp.readFile(op));
      };
      let tris;
      try {
        // duas de cada vez (o corpo é a peça lenta; as outras correm ao lado)
        tris = [];
        for (let i = 0; i < pecasPreview.length; i += 2) {
          tris.push(...await Promise.all(pecasPreview.slice(i, i + 2).map((e, k) => correr(e, i + k))));
        }
      } catch (e) {
        console.error('OpenSCAD stderr:', e.message);
        return res.status(500).json({ error: 'Falha ao gerar modelo 3D.', details: e.message });
      }
      const todos = [];
      for (const t of tris) for (let k = 0; k < t.length; k++) todos.push(t[k]);
      await fsp.writeFile(stlPath, stlBinario(todos, produtoId));
    } else {
    await fsp.writeFile(scadPath, scadContent, 'utf8');

    const child = spawn(OPENSCAD_BIN, ['-o', stlPath, scadPath], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d.toString().slice(0, 4000); });

    const timer    = setTimeout(() => child.kill('SIGKILL'), OPENSCAD_TIMEOUT_MS);
    const exitCode = await new Promise((resolve) => child.on('close', resolve));
    clearTimeout(timer);

    if (exitCode !== 0) {
      console.error('OpenSCAD stderr:', stderr);
      return res.status(500).json({ error: 'Falha ao gerar modelo 3D.', details: stderr });
    }
    }

    // ── 9. Upload STL ────────────────────────────────────────────────────
    const stlBuffer = await fsp.readFile(stlPath);
    const stlUrl    = await uploadFile(BUCKET, stlStorage, stlBuffer, 'model/stl');

    if (!stlUrl) {
      return res.status(500).json({ error: 'Erro no upload do STL.' });
    }

    const response = { success: true, url: stlUrl, cached: false, mode: renderMode };

    // ── 10. Guia TXT (HueForge ou Multicor) ─────────────────────────────
    if (needsTxt) {
      let txtContent;

      if (isHueforge) {
        txtContent = buildHueforgeTxt({
          numCores     : Number(params.num_cores      ?? 4),
          layerHeight  : Number(params.layer_height   ?? 0.12),
          espessuraBase: Number(params.espessura_base ?? 1.0),
          alturaRelevo : Number(params.altura_relevo  ?? 2.0),
          larguraMm    : Number(params.largura_mm     ?? 100),
          alturaMm     : Number(params.altura_mm      ?? 100),
        });
      } else if (isMulticor) {
        const nc = Number(params.num_cores ?? 3);
        txtContent = buildColorChangeTxt({
          nome      : String(params.nome ?? 'Nome'),
          numCores  : nc,
          layerHeight: Number(params.layer_height ?? 0.2),
          espCor1   : Number(params.esp_cor1 ?? 2.0),
          espCor2   : nc >= 2 ? Number(params.esp_cor2 ?? 1.5) : 0,
          espCor3   : nc >= 3 ? Number(params.esp_cor3 ?? 2.0) : 0,
        });
      }

      if (txtContent) {
        const txtFilename = `${produtoId}_${paramsHash}.txt`;
        const txtStorage  = `${folder}/${txtFilename}`;
        const txtUrl      = await uploadFile(BUCKET, txtStorage,
                                             Buffer.from(txtContent, 'utf8'), 'text/plain');
        if (txtUrl) response.txtUrl = txtUrl;
      }
    }

    return res.json(response);

  } catch (err) {
    const status = err.status || 500;
    console.error('gerar-stl-pro error:', err.message);
    return res.status(status).json({ error: err.message || 'Erro interno.' });
  } finally {
    // Limpar ficheiros temporários
    for (const f of tempFiles) {
      try { await fsp.unlink(f); } catch (_) {}
    }
  }
}
