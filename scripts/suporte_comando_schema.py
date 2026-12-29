# Gera scripts/insert_suporte_comando.sql a partir do template (templates/suporte_comando.scad).
import json, os
R = os.path.dirname(os.path.abspath(__file__))
PAL = [dict(hex=h, nome=n) for h, n in [("#FFFFFF","Branco"),("#111111","Preto"),("#9CA3AF","Cinzento"),("#E0A526","Dourado"),("#C0C0C0","Prateado"),("#DC2626","Vermelho"),("#F97316","Laranja"),("#FACC15","Amarelo"),("#16A34A","Verde"),("#38BDF8","Azul claro"),("#1E3A8A","Azul"),("#7C3AED","Roxo"),("#F472B6","Rosa")]]
TODO = "Suporte completo"
SO = dict(gerar=dict(eq=TODO))
def campo(o, d, so=False, extra=None, **ui):
    if so: ui["visible_when"] = SO
    return dict(extra or {}, order=o, default=d, ui=ui)
def sl(o, label, d, a, b, step=1, so=False):
    return campo(o, d, so, dict(type="number", unit="mm", min=a, max=b), widget="slider", label=label, step=step)
def cor(o, label, d, so=False): return campo(o, d, so, widget="color", label=label, paleta=PAL)
def sel(o, label, d, ops, so=False): return campo(o, d, so, widget="select", label=label, options=ops)
schema = dict(engine="openscad", version=1, preview_por_partes=True,
  ajuste_texto=dict(campos=["nick"], largura_util=68, tamanho_param_por_campo=dict(nick="tamanho_nick")),
  multicor=dict(param_impressao="impressao", agrupar_por_cor=False,
    partes=[dict(modo="placa", nome="Placa", cor_param="cor_placa"), dict(modo="nick", nome="Nick", cor_param="cor_nick"),
            dict(modo="suporte", nome="Suporte", cor_param="cor_suporte", so_quando=dict(gerar=TODO))],
    sem_ams_ficheiros=[dict(nome="placa_nick.stl", params=dict(modo="placa_toda")), dict(nome="suporte.stl", params=dict(modo="suporte"), so_quando=dict(gerar=TODO))],
    texto_sem_ams=["Impressão sem AMS (tudo sem suportes):",
      "  suporte.stl — o suporte de pé, tal como vem no ficheiro, numa só cor.",
      "  placa_nick.stl — a placa deitada, com o nick para cima. Começa com a cor da placa e põe",
      "  uma troca de cor (Color Change / Pause / M600) aos 2,40 mm para o nick.",
      "", "Montagem: a placa cola-se (ou fixa-se com fita dupla-face) no encaixe da frente da base.",
      "Experimenta o comando no suporte antes de imprimires mais: as medidas de cada comando são aproximadas."],
    notas_guia=["Imprime sem suportes: o suporte de pé e a placa deitada.",
      "A placa cola-se (ou fixa-se com fita dupla-face) no encaixe da frente da base.",
      "Experimenta o comando no suporte antes de imprimires mais: as medidas são aproximadas."]),
  parameters=dict(
    apoio=dict(order=0, default="comando", ui=dict(widget="hidden")),
    gerar=sel(1, "O que queres imprimir", TODO, [TODO, "Só a placa do nick"]),
    comando=sel(2, "Para que comando", "PS5", ["PS5", "Xbox", "Universal"], True),
    nick=campo(3, "NICK", widget="text", label="Nick", maxLength=16),
    fonte=sel(4, "Tipo de letra", "Open Sans", ["Open Sans","Oswald","Anton","Baloo 2","Racing Sans One","Luckiest Guy","Chewy","Sigmar One","Lobster","Pacifico","Aladin","Amarante","Benne","Gloria Hallelujah","Press Start 2P"]),
    tamanho_nick=sl(5, "Tamanho do nick (encolhe sozinho para caber)", 10, 5, 12, 0.5),
    ajuste_largura=sl(6, "Largura do berço entre os punhos (0 = medida normal)", 0, -8, 8, 1, True),
    ajuste_espessura=sl(7, "Espaço para a espessura do comando (0 = medida normal)", 0, -8, 10, 1, True),
    largura_cabo=sl(8, "Passagem para o cabo dos auscultadores", 15, 10, 18, 1, True),
    folga=sl(9, "Folga da placa no encaixe (aumenta se ficar apertada)", 0.25, 0.1, 0.5, 0.05, True),
    impressao=sel(20, "Impressora", "AMS (3MF multicor)", ["AMS (3MF multicor)", "Sem AMS (troca de cor manual)"]),
    cor_suporte=cor(21, "Cor do suporte", "#FFFFFF", True), cor_placa=cor(22, "Cor da placa", "#1E3A8A"), cor_nick=cor(23, "Cor do nick", "#FFFFFF"),
    info_comando=dict(order=99, default=None, ui=dict(widget="info", text="🎮 Suporte de secretária para um comando, com o teu nick numa placa à parte que se cola na frente. Escolhe PS5, Xbox ou Universal; a ranhura do meio deixa ligar os auscultadores com o comando pousado. As medidas dos comandos são aproximadas: se o teu tiver capa ou ficar apertado, ajusta a largura e a espessura. Para mudar só o nome, escolhe \"Só a placa do nick\". Imprime sem suportes. Modelo independente, sem ligação às marcas dos comandos.")),
  ))
desc = "Suporte de secretária para comando de PS5, Xbox ou universal, com o teu nick numa placa trocável à frente. Berço inclinado, base larga e passagem para o cabo dos auscultadores."
scad = open(f"{R}/../templates/suporte_comando.scad", encoding="utf-8").read()
sql = f"""-- Suporte para comando com nick (gerado por scripts/suporte_comando_schema.py). Entra como rascunho.
insert into prod_designs (id, nome, descricao, tags, familia, estado, acesso_maker, qualidade_preview, qualidade_final, generation_schema, scad_template)
values ('suporte_comando', 'Suporte para Comando com Nick', '{desc}',
  array['suporte','comando','gaming','gamer','nick','ps5','xbox','secretária'], 'Suportes', 'rascunho', 'gratuito', 36, 100,
  $js${json.dumps(schema, ensure_ascii=False, separators=(',', ':'))}$js$::jsonb,
  $scad${scad}$scad$)
on conflict (id) do update set descricao = excluded.descricao, generation_schema = excluded.generation_schema, scad_template = excluded.scad_template;
"""
open(f"{R}/insert_suporte_comando.sql", "w", encoding="utf-8").write(sql)
json.dump(schema, open("/tmp/sc_schema.json", "w"), ensure_ascii=False)
