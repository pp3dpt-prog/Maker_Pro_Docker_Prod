# Gera scripts/insert_caixa_empilhavel.sql a partir do template (templates/caixa_empilhavel.scad).
import json, os
R = os.path.dirname(os.path.abspath(__file__))
PAL = [dict(hex=h, nome=n) for h, n in [("#FFFFFF","Branco"),("#111111","Preto"),("#9CA3AF","Cinzento"),("#E0A526","Dourado"),("#C0C0C0","Prateado"),("#DC2626","Vermelho"),("#F97316","Laranja"),("#FACC15","Amarelo"),("#16A34A","Verde"),("#38BDF8","Azul claro"),("#1E3A8A","Azul"),("#7C3AED","Roxo"),("#F472B6","Rosa")]]
CAIXA = "Caixa completa"
def sl(o, label, d, a, b, step=1, vis=True):
    ui = dict(widget="slider", label=label, step=step)
    return dict(type="number", unit="mm", order=o, default=d, min=a, max=b, ui=ui)
def cor(o, label, d, so_caixa=False):
    ui = dict(widget="color", label=label, paleta=PAL)
    if so_caixa: ui["visible_when"] = dict(gerar=dict(eq=CAIXA))
    return dict(order=o, default=d, ui=ui)
def sel(o, label, d, ops, so_caixa=False):
    ui = dict(widget="select", label=label, options=ops)
    if so_caixa: ui["visible_when"] = dict(gerar=dict(eq=CAIXA))
    return dict(order=o, default=d, ui=ui)
div = sl(7, "Divisórias (paralelas aos lados)", 0, 0, 3); del div["unit"]; div["ui"]["visible_when"] = dict(gerar=dict(eq=CAIXA))
prof = sl(3, "Profundidade", 155, 80, 220); prof["ui"]["visible_when"] = dict(gerar=dict(eq=CAIXA))
schema = dict(engine="openscad", version=1, preview_por_partes=True,
  ajuste_texto=dict(campos=["texto"], largura_util=87, largura_util_param="largura", largura_util_margem=23, tamanho_param_por_campo=dict(texto="tamanho_texto")),
  multicor=dict(param_impressao="impressao", agrupar_por_cor=False,
    partes=[dict(modo="etiqueta", nome="Etiqueta", cor_param="cor_etiqueta"), dict(modo="texto", nome="Texto da etiqueta", cor_param="cor_texto"),
            dict(modo="corpo", nome="Caixa", cor_param="cor_corpo", so_quando=dict(gerar=CAIXA)), dict(modo="base", nome="Fundo da caixa", cor_param="cor_base", so_quando=dict(gerar=CAIXA))],
    sem_ams_ficheiros=[dict(nome="etiqueta.stl", params=dict(modo="etiqueta_toda")), dict(nome="caixa.stl", params=dict(modo="caixa"), so_quando=dict(gerar=CAIXA))],
    texto_sem_ams=["Impressão sem AMS (tudo sem suportes):",
      "  caixa.stl — a caixa de pé. Para o fundo de outra cor, começa com a cor do fundo e põe uma",
      "  troca de cor (Color Change / Pause / M600) aos 4,00 mm.",
      "  etiqueta.stl — a etiqueta deitada, com o texto para cima. Começa com a cor da etiqueta e põe",
      "  uma troca de cor aos 1,60 mm para o texto.",
      "", "Montagem: a etiqueta entra por cima, na ranhura da frente.",
      "Empilhar: caixas com a mesma largura e a mesma espessura de parede; a mais funda fica em baixo,",
      "alinhadas pelas costas."],
    notas_guia=["Imprime sem suportes: a caixa de pé e a etiqueta deitada.",
      "A etiqueta entra por cima, na ranhura da frente da caixa.",
      "Empilham as caixas com a mesma largura e espessura de parede, a mais funda em baixo."]),
  parameters=dict(
    caixa=dict(order=0, default="empilhavel", ui=dict(widget="hidden")),
    gerar=sel(1, "O que queres imprimir", CAIXA, [CAIXA, "Só a etiqueta"]),
    largura=sl(2, "Largura", 110, 60, 220), profundidade=prof,
    altura=sl(4, "Altura", 60, 35, 150),
    altura_frente=sl(5, "Altura da frente e da etiqueta (até 60 % da altura)", 24, 18, 90),
    textura=sel(6, "Desenho dos lados", "Ranhuras", ["Ranhuras", "Favo de mel", "Lisa"], True), divisorias=div,
    texto=dict(order=8, default="Parafusos", ui=dict(widget="text", label="Texto da etiqueta", maxLength=24)),
    fonte=sel(9, "Tipo de letra", "Open Sans", ["Open Sans","Oswald","Anton","Baloo 2","Racing Sans One","Luckiest Guy","Chewy","Sigmar One","Lobster","Pacifico","Aladin","Amarante","Benne","Gloria Hallelujah","Press Start 2P"]),
    tamanho_texto=sl(10, "Tamanho do texto (encolhe sozinho para caber)", 9, 4, 30, 0.5),
    parede=sl(12, "Espessura das paredes (igual em todas as que vais empilhar)", 2, 1.6, 3, 0.2),
    folga=sl(13, "Folga da etiqueta e do encaixe (aumenta se ficar apertado)", 0.25, 0.1, 0.5, 0.05),
    impressao=sel(20, "Impressora", "AMS (3MF multicor)", ["AMS (3MF multicor)", "Sem AMS (troca de cor manual)"]),
    cor_corpo=cor(21, "Cor da caixa", "#1E3A8A", True), cor_base=cor(22, "Cor do fundo", "#111111", True),
    cor_etiqueta=cor(23, "Cor da etiqueta", "#FFFFFF"), cor_texto=cor(24, "Cor do texto", "#111111"),
    info_caixa=dict(order=99, default=None, ui=dict(widget="info", text="📦 Caixas que se empilham e continuam abertas à frente, com uma etiqueta que entra por cima e se troca quando quiseres. Empilham todas as que tenham a mesma largura e a mesma espessura de parede, mesmo com alturas e profundidades diferentes: a mais funda fica em baixo, alinhadas pelas costas. Para mudar só o nome, escolhe \"Só a etiqueta\" e mantém a largura, a altura, a altura da frente e a folga da caixa. Imprime sem suportes. Confirma se as medidas cabem na tua impressora.")),
  ))
desc = "Caixa de arrumação empilhável à tua medida, com a frente aberta e etiqueta trocável com texto. Encaixam umas nas outras sem escorregar, mesmo com alturas e profundidades diferentes. Com divisórias, três desenhos de lado e várias cores."
scad = open(f"{R}/../templates/caixa_empilhavel.scad", encoding="utf-8").read()
json.dump(schema, open("/tmp/ce_schema.json", "w"), ensure_ascii=False)
sql = f"""-- Caixa empilhável com etiqueta (gerado por scripts/caixa_empilhavel_schema.py). Entra como rascunho.
insert into prod_designs (id, nome, descricao, tags, familia, estado, acesso_maker, qualidade_preview, qualidade_final, generation_schema, scad_template)
values ('caixa_empilhavel', 'Caixa Empilhável com Etiqueta', '{desc}',
  array['caixa','empilhável','etiqueta','arrumação','organizador','parafusos','oficina'], 'Caixas & Organização', 'rascunho', 'gratuito', 36, 100,
  $js${json.dumps(schema, ensure_ascii=False, separators=(',', ':'))}$js$::jsonb,
  $scad${scad}$scad$)
on conflict (id) do update set descricao = excluded.descricao, generation_schema = excluded.generation_schema, scad_template = excluded.scad_template;
"""
open(f"{R}/insert_caixa_empilhavel.sql", "w", encoding="utf-8").write(sql)
