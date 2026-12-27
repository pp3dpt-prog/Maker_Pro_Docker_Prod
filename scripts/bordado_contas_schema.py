# Gera scripts/insert_bordado_contas.sql: ponto cruz (porta-chaves, etiqueta, moldura) e contas com letras,
# e scripts/insert_candeeiro_modular.sql: candeeiro de peças empilhadas.
# As paletas de cor são copiadas do ambientador_carro (a mesma lista de cores do site).
import json, os
R = os.path.dirname(os.path.abspath(__file__))
F = ["Baloo 2","Lobster","Pacifico","Chewy","Luckiest Guy","Sigmar One","Anton","Oswald","Open Sans","Racing Sans One","Gloria Hallelujah","Amarante","Aladin","Press Start 2P"]
def sl(o,l,d,a,b,step=1,unit="mm",vis=None):
    u=dict(widget="slider",label=l,step=step)
    if vis: u["visible_when"]=vis
    r=dict(type="number",order=o,default=d,min=a,max=b,ui=u)
    if unit: r["unit"]=unit
    return r
def sel(o,l,d,ops,vis=None):
    u=dict(widget="select",label=l,options=ops)
    if vis: u["visible_when"]=vis
    return dict(order=o,default=d,ui=u)
def cor(o,l,d,vis=None):
    u=dict(widget="color",label=l)
    if vis: u["visible_when"]=vis
    return dict(order=o,default=d,ui=u)
hid=lambda v: dict(order=0,default=v,ui=dict(widget="hidden"))
txt=lambda o,l,d,m: dict(order=o,default=d,ui=dict(widget="text",label=l,maxLength=m))
info=lambda t: dict(order=99,default=None,ui=dict(widget="info",text=t))
AMS=["AMS (3MF multicor)","Sem AMS (troca de cor manual)"]
imp=lambda ops=AMS: sel(20,"Impressora",ops[0],ops)
pontos=lambda a,b,lo,hi: dict(pontos_largura=sl(3,"Pontos na largura",a,lo,hi,unit=None),pontos_altura=sl(4,"Pontos na altura",b,lo,hi,unit=None),ponto_mm=sl(5,"Tamanho de cada ponto (2,5 mm é fácil de bordar)",2.5,2,4,0.1))
folga=sl(13,"Folga da grelha (aumenta se não entrar)",0.2,0.05,0.5,0.05)
BORDAR="Cada cruz usa 4 furos, como no tecido Aida; borda-se com linha de bordar e agulha de ponta redonda. O bordado que aparece na pré-visualização é só um exemplo: não faz parte da peça. "
D=[]
D.append(("porta_chaves_ponto_cruz","Porta-chaves para Bordar em Ponto Cruz","Porta-chaves","ponto-cruz",
 "Porta-chaves com uma grelha à parte para bordar em ponto cruz: borda-se, encaixa-se e está pronto a oferecer. Cinco formas, número de pontos à escolha e texto gravado atrás.",
 ["ponto cruz","bordar","porta-chaves","oferta","artesanato"],
 dict(peca_pp3d=hid("ponto-cruz"),produto=hid("portachaves"),forma=sel(1,"Forma","Flor",["Flor","Coração","Ondas","Gato","Redonda"]),**pontos(10,10,6,24),
  texto=txt(7,"Texto gravado atrás (opcional)","",20),fonte=sel(8,"Tipo de letra","Baloo 2",F),tamanho_texto=sl(9,"Tamanho do texto (encolhe sozinho para caber)",7,3,14,0.5),folga=folga,impressao=imp(),
  cor_moldura=cor(21,"Cor do porta-chaves","#F472B6"),cor_grelha=cor(22,"Cor da grelha","#FFFFFF"),
  info_pc=info("🧵 Duas peças: o porta-chaves e a grelha. "+BORDAR+"Depois de bordada, a grelha entra pela frente e fica apertada; se ficar larga, uma gota de cola em cada canto. Imprime sem suportes."))))
D.append(("etiqueta_ponto_cruz","Etiqueta de Presente para Bordar","Etiquetas","ponto-cruz",
 "Etiqueta de presente com a grelha de ponto cruz já incluída: borda-se diretamente e prende-se com uma fita. Quatro formas, texto e rebordo a outra cor.",
 ["ponto cruz","bordar","etiqueta","presente","oferta","artesanato"],
 dict(peca_pp3d=hid("ponto-cruz"),produto=hid("etiqueta"),forma=sel(1,"Forma","Clássica",["Clássica","Arco","Ondas","Bilhete"]),**pontos(14,16,6,40),
  espessura=sl(6,"Espessura",1.6,1,3,0.2),texto=txt(7,"Texto por baixo (opcional)","Para ti",20),fonte=sel(8,"Tipo de letra","Pacifico",F),tamanho_texto=sl(9,"Tamanho do texto (encolhe sozinho para caber)",7,3,14,0.5),
  rebordo=dict(type="boolean",order=10,default=True,ui=dict(widget="checkbox",label="Rebordo em relevo")),impressao=imp(),
  cor_moldura=cor(21,"Cor da etiqueta","#FFFFFF"),cor_relevo=cor(22,"Cor do texto e do rebordo","#DC2626"),
  info_pc=info("🎁 Uma só peça. "+BORDAR+"Remata as linhas por trás. O furo de cima é para a fita. Imprime deitada, sem suportes."))))
FL=["Flores","Rosas","Margaridas","Folhagem","Sem floreados"]
cf=dict(floreado=dict(**{"in":FL[:3]})); cn=dict(floreado=dict(ne="Sem floreados"))
D.append(("moldura_ponto_cruz","Moldura de Parede para Ponto Cruz","Casa & Decoração","ponto-cruz",
 "Moldura de parede com flores e folhas em relevo 3D à volta de uma grelha para bordar em ponto cruz. A grelha entra por trás e a moldura já traz o furo para pendurar.",
 ["ponto cruz","bordar","moldura","quadro","flores","parede","decoração"],
 dict(peca_pp3d=hid("ponto-cruz"),produto=hid("moldura"),floreado=sel(1,"Floreado","Flores",FL),**pontos(30,30,14,60),
  largura_moldura=sl(6,"Largura da moldura (e tamanho das flores)",28,22,45),folga=folga,impressao=imp(),
  cor_moldura=cor(21,"Cor da moldura","#FFFFFF"),cor_flores=cor(22,"Cor das flores","#F472B6",cf),cor_folhas=cor(23,"Cor das folhas","#16A34A",cn),cor_miolos=cor(24,"Cor do centro das flores / bagas","#FACC15",cn),cor_grelha=cor(25,"Cor da grelha","#FFFFFF"),
  info_pc=info("🖼️ Duas peças: a moldura e a grelha. "+BORDAR+"A grelha entra por trás e fica presa em quatro linguetas. Atrás, em cima, há um furo de fechadura para um prego ou parafuso. Imprime sem suportes, com as flores para cima. O tamanho final aparece por baixo da pré-visualização: confirma se cabe na tua impressora."))))
ACERTO=lambda v=None: sl(13.5,"Acerto da frente, em graus (+ se a peça parar antes de ficar de frente, − se passar)",0,-45,45,1,unit=None,vis=v)
US=["Nome na horizontal","Nome na vertical","Candeeiro (casquilho E14)"]
ca=dict(usar=dict(eq=US[2])); cb=dict(usar=dict(ne=US[0])); cab=dict(usar=dict(eq=US[2]),abajur=dict(eq="Com abajur"))
D.append(("contas_letras","Contas com Letras — Nomes e Candeeiro","Casa & Decoração","contas-letras",
 "Contas grandes com uma letra cada, que encaixam umas nas outras para fazer nomes: deitados, em pé ou num candeeiro com base e abajur para casquilho E14 e lâmpada LED.",
 ["nome","letras","contas","candeeiro","quarto","decoração","personalizado"],
 dict(peca_pp3d=hid("contas-letras"),usar=sel(1,"Para que são as contas",US[0],US),nome=txt(2,"Nome (até 12 letras, 8 no candeeiro; * faz um coração)","MARIA",12),fonte=sel(3,"Tipo de letra","Baloo 2",F),
  tamanho=sl(4,"Tamanho de cada conta (no candeeiro, mínimo 46 mm)",50,26,80),abajur=sel(5,"Abajur","Com abajur",["Com abajur","Sem abajur"],ca),folga=sl(13,"Folga dos encaixes (aumenta se ficarem apertados)",0.25,0.1,0.5,0.05),acerto_frente=ACERTO(ca),
  impressao=imp(["AMS (letras embutidas)","Sem AMS (letras à parte, para colar)"]),
  cor_contas=cor(21,"Cor das contas","#FFFFFF"),cor_letras=cor(22,"Cor das letras","#111111"),cor_base=cor(23,"Cor da base","#1E3A8A",cb),cor_abajur=cor(24,"Cor do abajur","#FFFFFF",cab),
  info_contas=info("🔤 Uma conta por letra, que ficam todas viradas para a frente: nos nomes encaixam, no candeeiro enroscam. Imprimem sem suportes. Candeeiro: usa só um casquilho E14 com marcação CE e lâmpada LED até 6 W, nunca incandescente; imprime o topo e o abajur em PETG. A ligação a 230 V deve ser feita por quem saiba, e as instruções vão com o ficheiro."))))
PC=["Esfera","Cubo","Disco","Gomos","Torcido","Bola de futebol","Bola de basquetebol","Bola de ténis","Conta com letra"]
PO=["Cubo","Bola de futebol","Bola de basquetebol","Bola de ténis","Gomos","Esfera"]
PH=["#1E3A8A","#FFFFFF","#F97316","#FACC15","#16A34A","#FFFFFF"]
vis=lambda i: dict(num_pecas=dict(min=i)) if i>3 else None
pecas={f"peca_{i}":sel(1+i,f"Peça {i}"+(" (em baixo)" if i==1 else ""),PO[i-1],PC,vis(i)) for i in range(1,7)}
cores={f"cor_{i}":cor(20+i,f"Cor da peça {i}"+(" (em baixo)" if i==1 else ""),PH[i-1],vis(i)) for i in range(1,7)}
EF=["Plissado","Liso","Torcido","Ondas","Facetado","Acolchoado","Estrelas recortadas","Corações recortados","Bolinhas recortadas","Nome luminoso"]
ab=lambda *ef: dict(abajur=dict(eq="Com abajur"),**({"efeito_abajur":{"in":list(ef)}} if ef else {}))
ABJ=dict(efeito_abajur=sel(11.1,"Efeito do abajur","Plissado",EF,ab()),
  nome_abajur=txt(11.2,"Nome no abajur (à frente e atrás; brilha com a luz acesa)","MARIA",14),tamanho_nome_abajur=sl(11.3,"Tamanho do nome (encolhe sozinho para caber)",34,14,60,vis=ab("Nome luminoso")),
  relevo_abajur=sel(11.4,"Intensidade do efeito","Média",["Suave","Média","Forte"],ab(*[e for e in EF if e not in ("Liso","Facetado","Nome luminoso")])),
  detalhe_abajur=sel(11.5,"Tamanho do desenho","Médio",["Largo","Médio","Fino"],ab(*[e for e in EF if e not in ("Liso","Nome luminoso")])),
  forma_abajur=sel(11.6,"Forma do abajur","Cónico",["Cónico","Direito","Redondo","Sino"],ab()),altura_abajur=sl(11.7,"Altura do abajur",150,110,200,5,vis=ab()))
ABJ["nome_abajur"]["ui"]["visible_when"]=ab("Nome luminoso")
CM=("candeeiro_modular","Candeeiro Modular de Peças Empilhadas","Casa & Decoração","candeeiro-modular",
 "Candeeiro de mesa feito de peças que se enroscam umas nas outras e se trocam: esferas, cubos, discos, bolas de futebol, basquetebol e ténis, e contas com letras. De 3 a 6 peças, com base e abajur personalizável (dez efeitos, até com o nome a brilhar), para casquilho E14 e lâmpada LED.",
 ["candeeiro","modular","desporto","futebol","basquetebol","ténis","letras","quarto","decoração","personalizado"],
 dict(peca_pp3d=hid("candeeiro-modular"),num_pecas=sl(1,"Número de peças",4,3,6,unit=None),**pecas,
  letras=txt(8,"Letras ou números, de cima para baixo (um por cada \"Conta com letra\"; * faz um coração)","",6),fonte=sel(9,"Tipo de letra","Baloo 2",F),
  tamanho=sl(10,"Tamanho das peças",50,46,60),abajur=sel(11,"Abajur","Com abajur",["Com abajur","Sem abajur"]),**ABJ,folga=sl(13,"Folga das roscas (aumenta se ficarem presas)",0.25,0.1,0.5,0.05),acerto_frente=ACERTO(),
  impressao=imp(["AMS (desenhos e letras embutidos)","Sem AMS (desenhos gravados, letras para colar)"]),
  cores_bolas=sel(20.5,"Cores das bolas","Cores clássicas",["Cores clássicas","À minha escolha"]),**cores,
  cor_detalhes=cor(27,"Cor das letras (e das linhas das bolas, se escolheres as cores)","#111111"),cor_base=cor(28,"Cor da base","#1E3A8A"),cor_abajur=cor(29,"Cor do abajur","#FFFFFF",dict(abajur=dict(eq="Com abajur"))),
  info_candeeiro=info("💡 Escolhe as peças de baixo para cima; enroscam todas umas nas outras, param viradas para a frente e podes trocá-las depois, também pelas contas com letras feitas para candeeiro. Imprimem sem suportes. Usa só um casquilho E14 com marcação CE e lâmpada LED até 6 W, nunca incandescente; imprime o topo e o abajur em PETG e a base com 100 % de enchimento. A ligação a 230 V deve ser feita por quem saiba, e as instruções vão com o ficheiro.")))
def gera(ficheiro,titulo,D):
  out=[titulo]
  for id,nome,fam,ger,desc,tags,par in D:
    sch=dict(gerador=ger,version=1,parameters=par)
    out.append(f"""insert into prod_designs (id, nome, descricao, tags, familia, estado, acesso_maker, generation_schema)
values ('{id}', '{nome}', '{desc}', array[{','.join("'"+t+"'" for t in tags)}], '{fam}', 'rascunho', 'gratuito', $js${json.dumps(sch,ensure_ascii=False,separators=(',',':'))}$js$::jsonb)
on conflict (id) do update set nome = excluded.nome, descricao = excluded.descricao, tags = excluded.tags, generation_schema = excluded.generation_schema;""")
  ids=','.join("'"+d[0]+"'" for d in D)
  out.append(f"""update prod_designs d set generation_schema = jsonb_set(d.generation_schema, '{{parameters}}',
  (select jsonb_object_agg(k, case when v->'ui'->>'widget' = 'color' then jsonb_set(v, '{{ui,paleta}}', (select generation_schema->'parameters'->'cor_corpo'->'ui'->'paleta' from prod_designs where id = 'ambientador_carro')) else v end)
   from jsonb_each(d.generation_schema->'parameters') as e(k, v)))
where d.id in ({ids});""")
  open(f"{R}/{ficheiro}","w",encoding="utf-8").write('\n'.join(out)+'\n')
gera("insert_bordado_contas.sql","-- Ponto cruz e contas com letras (gerado por scripts/bordado_contas_schema.py). Entram como rascunho.",D)
gera("insert_candeeiro_modular.sql","-- Candeeiro modular (gerado por scripts/bordado_contas_schema.py). Entra como rascunho.",[CM])
