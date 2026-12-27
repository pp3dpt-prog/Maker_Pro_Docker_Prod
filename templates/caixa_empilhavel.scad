// ── CAIXA EMPILHÁVEL COM ETIQUETA TROCÁVEL ──
// Caixa de arrumação com a frente rebaixada (chega-se às peças mesmo empilhada) e uma etiqueta
// à parte, que entra por cima numa ranhura da parede da frente.
//
// Empilhar: o pé de cada caixa afunila a 45° e pousa no bordo de cima da caixa de baixo, também
// chanfrado a 45° — centra-se sozinha. Um dente de cada lado, sempre à mesma distância das COSTAS,
// entra num entalhe do pé e não a deixa escorregar para a frente. Empilham entre si todas as que
// tenham a mesma largura e a mesma espessura de parede; a altura e a profundidade podem variar
// (a mais funda em baixo). Cada caixa sobe (altura − 3,2 mm) à pilha.
//
// Imprime tudo sem suportes: a caixa de pé, a etiqueta deitada com o texto para cima.
// As duas cores da caixa separam-se por altura (Z_COR = 4 mm): sem AMS basta uma troca de cor.
//
// Parâmetros:
//   largura, profundidade, altura   medidas exteriores (mm)
//   altura_frente     altura da parede da frente (limitada a 60 % da altura)
//   parede            espessura das paredes (mm)
//   divisorias        0–3 divisórias paralelas aos lados
//   textura           "Lisa" | "Ranhuras" | "Favo de mel"  (lados, por fora)
//   texto, fonte, tamanho_texto     etiqueta; esc_texto (0–1) vem do servidor (ajuste_texto)
//   folga             folga da etiqueta e do encaixe (mm)
//   modo              "base" | "corpo" | "caixa" (base + corpo) | "etiqueta" | "texto" |
//                     "etiqueta_toda" | "tudo" | "pilha" (só para conferir)
// Se mudares as fórmulas, muda também Maker_Pro_Frontend_Prod/lib/caixaEmpilhavel.ts.

function _n(v, d) = is_num(v) ? v : d;
function _c(v, a, b) = min(max(v, a), b);

function W()   = _c(_n(largura, 110), 60, 220);
function D()   = _c(_n(profundidade, 155), 80, 220);
function H()   = _c(_n(altura, 60), 35, 150);
function HF()  = _c(_n(altura_frente, 24), 18, max(18, 0.6 * H()));
function PA()  = _c(_n(parede, 2), 1.6, 3);
function FO()  = _c(_n(folga, 0.25), 0.1, 0.5);
function NDIV()= round(_c(_n(divisorias, 0), 0, 3));
function TEX() = is_undef(textura) ? "Ranhuras" : textura;
function TXT() = is_undef(texto) ? "Parafusos" : texto;
function FONTE() = is_undef(fonte) ? "Open Sans" : fonte;
function MODO()  = is_undef(modo) ? "tudo" : modo;

Z_COR = 4;      // altura do pé = altura da troca de cor
FUNDO = 1.6;    // espessura do fundo
CH    = 6;      // canto cortado (planta)
TOPO  = 0.8;    // parte plana do bordo de cima
DENTE_Y = 30;   // centro do dente, a partir das costas
DENTE_L = 10;
DENTE_H = 1.2;  // quanto o dente sobe acima do bordo
LABIO = 1.2;    // moldura à frente da etiqueta
ET    = 1.6;    // espessura da etiqueta
RELEVO = 0.6;   // relevo do texto
ATRAS = 1.6;    // parede atrás da etiqueta
MARG  = 2.5;    // quanto a moldura tapa a etiqueta (lados)
Z_RAN = Z_COR + 1.2;   // fundo da ranhura da etiqueta
E = 0.01;

function TF()  = LABIO + ET + 2 * FO() + ATRAS;         // espessura da parede da frente
function A()   = Z_COR - PA() - FO();                   // parte direita do pé
function fora(z) = z <= A() ? PA() + FO() : max(0, Z_COR - z);   // recuo exterior à altura z
function dentro(z) = fora(z) + PA();                    // recuo da cavidade à altura z
function ENC() = Z_COR - TOPO;                          // quanto uma caixa entra na de baixo (3,2)
function Z_ENT() = ENC() + DENTE_H + 0.3;               // topo do entalhe do dente
function Y0()  = CH + 2;                                // a curva dos lados começa aqui…
function Y1()  = Y0() + min(0.8 * (H() - HF()), D() - 45 - Y0());   // …e acaba aqui
function LX()  = CH + 1;                                // ranhura da etiqueta: x de LX a W-LX
function LE()  = W() - 2 * LX() - 2 * FO();             // etiqueta: largura
function AE()  = HF() - Z_RAN - 0.3;                    // etiqueta: altura
function AV()  = HF() - Z_RAN - 1.5;                    // etiqueta: altura à vista
function TS()  = min(_c(_n(tamanho_texto, 9), 4, 30) * _c(_n(esc_texto, 1), 0.05, 1), 0.62 * AV());

// ---------- 2D ----------
module planta(r = 0) {
    w = W(); d = D();
    offset(delta = -r) polygon([[CH, 0], [w - CH, 0], [w, CH], [w, d - CH], [w - CH, d], [CH, d], [0, d - CH], [0, CH]]);
}
// perfil dos lados (y, z), de z0 para cima: baixo à frente, sobe em curva suave até ao bordo
function curva() = [for (i = [0:20]) let(t = i / 20) [Y0() + (Y1() - Y0()) * t, HF() + (H() - HF()) * (1 - cos(180 * t)) / 2]];
module perfil(z0, topo) {
    intersection() {
        polygon(concat([[0, z0], [0, HF()]], curva(), [[D(), H()], [D(), z0]]));
        translate([0, z0]) square([D(), topo - z0]);
    }
}
// desenho dos lados (y, z)
module padrao() {
    if (TEX() == "Ranhuras")
        for (y = [CH + 5 : 5 : D() - CH - 5]) translate([y - 1.1, 0]) square([2.2, H()]);
    else if (TEX() == "Favo de mel") {
        s = max(9, sqrt(D() * H() / 190));   // caixas grandes: favos maiores (senão o servidor demora demais)
        for (j = [0 : ceil(H() / (s * 0.866))], i = [0 : ceil(D() / s)])
            translate([(i + (j % 2) / 2) * s, j * s * 0.866]) rotate(30) circle(r = (s - 1.8) / sqrt(3), $fn = 6);
    }
}
module painel() {
    intersection() {
        padrao();
        intersection() {
            offset(delta = -4) perfil(Z_COR, H());
            translate([CH + 3, 0]) square([D() - 2 * CH - 6, H() - 6]);
        }
    }
}

// ---------- volumes ----------
module fatia(z, r) { translate([0, 0, z]) linear_extrude(E) planta(r); }
module lado_x(x, e) { translate([x, 0, 0]) rotate([90, 0, 90]) linear_extrude(e) children(); }  // (y,z) → extrude em x

module cheio() {
    linear_extrude(A()) planta(fora(0));                       // (união, não um só hull: o perfil é côncavo)
    hull() { fatia(A() - E, fora(0)); fatia(Z_COR - E, 0); }
    translate([0, 0, Z_COR - E]) linear_extrude(H() - Z_COR + E) planta();
}
module cavidade() {
    intersection() {
        union() {
            if (A() > FUNDO) translate([0, 0, FUNDO]) linear_extrude(A() - FUNDO + E) planta(dentro(0));
            hull() { fatia(max(A(), FUNDO), dentro(max(A(), FUNDO))); fatia(Z_COR, PA()); }
            translate([0, 0, Z_COR]) linear_extrude(H()) planta(PA());
        }
        translate([0, TF(), 0]) cube([W(), D(), 2 * H()]);
    }
}
module bordo() {      // chanfro a 45° no lado de dentro do bordo de cima
    c = PA() - TOPO;
    hull() {
        translate([0, 0, H() - c]) linear_extrude(E) planta(PA());
        translate([0, 0, H() + E]) linear_extrude(E) planta(TOPO - E);
    }
}
module frente_cortada() {
    lado_x(-1, W() + 2) polygon(concat([[-1, HF()]], curva(), [[Y1(), H() + 9], [-1, H() + 9]]));
}
module dente(x) {
    z0 = H() - (PA() - TOPO) - 0.5; y = D() - DENTE_Y;
    lado_x(x, PA()) polygon([[y - DENTE_L/2, z0], [y + DENTE_L/2, z0], [y + DENTE_L/2, H()],
        [y + DENTE_L/2 - 1, H() + DENTE_H], [y - DENTE_L/2 + 1, H() + DENTE_H], [y - DENTE_L/2, H()]]);
}
module entalhe(x) {   // no pé: aloja o dente da caixa de baixo
    translate([x, D() - DENTE_Y - DENTE_L/2 - 0.4, -1]) cube([PA() + FO() + 1, DENTE_L + 0.8, Z_ENT() + 1]);
}
module reforco(lado) { // por dentro, à volta do entalhe (o topo a 45°)
    p = 2 * PA() + FO(); zt = Z_ENT() + 1.2; l = DENTE_L + 0.8 + 2 * PA();
    translate([lado > 0 ? 0 : W(), D() - DENTE_Y + l/2, 0]) mirror([lado > 0 ? 0 : 1, 0, 0])
        rotate([90, 0, 0]) linear_extrude(l)
            polygon([[PA() - 0.2, FUNDO - 0.2], [p, FUNDO - 0.2], [p, zt], [PA() - 0.2, zt + p - PA() + 0.2]]);
}
module ranhura_etiqueta() {
    translate([LX(), LABIO, Z_RAN]) cube([W() - 2 * LX(), ET + 2 * FO(), H()]);
    translate([LX() + MARG, -1, Z_RAN + 1.5]) cube([W() - 2 * LX() - 2 * MARG, LABIO + 1 + E, H()]);
    // meia-lua para o dedo, atrás da etiqueta
    translate([W() / 2, LABIO + ET, HF()]) rotate([-90, 0, 0]) cylinder(r = min(7, AV() * 0.6), h = ATRAS + 2, $fn = 40);
}
module caixa(desenho = true) {
    difference() {
        union() {
            difference() {
                cheio();
                difference() {
                    cavidade();
                    reforco(1); reforco(-1);
                    if (NDIV() > 0) for (i = [1 : NDIV()])
                        lado_x(PA() + (W() - 2 * PA()) * i / (NDIV() + 1) - 0.6, 1.2) perfil(0, H() - ENC() - 0.8);
                }
                bordo();
            }
            dente(0); dente(W() - PA());
        }
        frente_cortada();
        entalhe(-1); entalhe(W() - PA() - FO());
        ranhura_etiqueta();
        if (desenho && TEX() != "Lisa") { lado_x(-1, 1.6) painel(); lado_x(W() - 0.6, 1.6) painel(); }
    }
}
module base()  { intersection() { caixa(false); translate([-5, -5, -5]) cube([W() + 10, D() + 10, Z_COR + 5]); } }
module corpo() { difference()   { caixa(); translate([-5, -5, -5]) cube([W() + 10, D() + 10, Z_COR + 5]); } }

// etiqueta deitada, canto na origem
module etiqueta() { linear_extrude(ET) offset(delta = 1, chamfer = true) offset(delta = -1) square([LE(), AE()]); }
module texto3d() {
    if (len(TXT()) > 0) translate([LE() / 2, AE() - AV() / 2 + 0.15, ET]) linear_extrude(RELEVO)
        text(TXT(), size = TS(), font = FONTE(), halign = "center", valign = "center");
}
module na_mesa() { translate([LX() + FO(), -AE() - 8, 0]) children(); }
module na_ranhura() { translate([LX() + FO(), LABIO + ET + FO(), Z_RAN]) rotate([90, 0, 0]) children(); }

if (MODO() == "base") base();
else if (MODO() == "corpo") corpo();
else if (MODO() == "caixa") caixa();
else if (MODO() == "etiqueta") na_mesa() etiqueta();
else if (MODO() == "texto") na_mesa() texto3d();
else if (MODO() == "etiqueta_toda") na_mesa() { etiqueta(); texto3d(); }
else if (MODO() == "pilha") for (k = [0, 1]) translate([0, 0, k * (H() - ENC())]) { caixa(); na_ranhura() { etiqueta(); texto3d(); } }
else { caixa(); na_mesa() { etiqueta(); texto3d(); } }
