// ── BOLA DE NATAL DE ENROSCAR COM NOME ──
// Bola oca em duas metades que se enroscam numa rosca (anel com rosca macho dos dois lados):
// abre-se para pôr lá dentro um doce, um bilhete, um vale de presente… e pendura-se na árvore
// pela argola da metade de cima. O nome fica em relevo à frente, na metade de cima.
// As três peças imprimem-se sem suportes, lado a lado:
//   - metade de cima e metade de baixo: com a abertura na mesa (cúpula para cima); por dentro,
//     junto à abertura, uma cinta com rosca fêmea;
//   - rosca: anel de pé, oco (a abertura útil é o furo do anel), com rosca macho e entradas
//     chanfradas nas duas pontas. Enrosca-se numa metade e depois a outra enrosca por cima;
//     o anel é mais curto que as duas cintas juntas, por isso as metades encostam no equador.
// Parâmetros: diametro (50–120), parede (1.2–3), nome, fonte, relevo_nome (0.6–2), argola,
//   folga_rosca (0.2–0.6), modo (ver bola_natal(), mais abaixo; as cores das peças vêm de
//   generation_schema.multicor: cor_cima, cor_nome, cor_baixo, cor_anel). esc_nome (0–1): calculado pelo servidor
//   (lib/textFit.js) para o nome caber em 70 % do diâmetro (letra de 16 % do diâmetro).
// O nome é projetado de frente na esfera (visto de frente lê-se como texto plano).
// A mesma conta está em Maker_Pro_Frontend_Prod/lib/natalDeco.ts (bolaNatal) — se mudares
// alguma medida aqui, muda lá também.
function _D()    = _cl(is_undef(diametro) ? 80 : diametro, 50, 120);
function _w()    = _cl(is_undef(parede) ? 1.6 : parede, 1.2, 3);
function _rel()  = _cl(is_undef(relevo_nome) ? 1 : relevo_nome, 0.6, 2);
function _fg()   = _cl(is_undef(folga_rosca) ? 0.35 : folga_rosca, 0.2, 0.6);
function _fonte() = is_undef(fonte) ? "Luckiest Guy" : fonte;
function _nome() = is_undef(nome) ? "Maria" : nome;
function _escN() = is_undef(esc_nome) ? 1 : esc_nome;
function _arg()  = _sim(is_undef(argola) ? true : argola);
function _modo() = is_undef(modo) ? "tudo" : modo;

// medidas derivadas (iguais em natalDeco.ts)
BN_P = 2.5;                                   // passo da rosca
BN_HD = 0.52 * BN_P;                          // profundidade do filete
function _R()  = _D() / 2;
function _r()  = _R() - _w();                 // raio de dentro da casca
function _rT() = _r() - 2 - _fg();            // raio da crista da rosca macho (anel)
function _hb() = 8;                           // altura da cinta com rosca (cada metade)
function _Hr() = 2 * _hb() - 0.8;             // altura do anel
function _rI() = _rT() - BN_HD - 1.6;         // furo do anel (abertura útil)
function _k()  = _D() / 100;

NA_BN = 96;                                   // segmentos à volta das roscas
// rosca trapezoidal de 60° (igual à do suporte de telemóvel), direita
function _bn_frac(x) = x - floor(x);
function _bn_prof(u) = u < 0.2 ? 0 : u < 0.5 ? (u - 0.2) / 0.3 : u < 0.7 ? 1 : (1 - u) / 0.3;
function bn_rosca(a, z, extra) = _rT() - BN_HD + BN_HD * _bn_prof(_bn_frac(z / BN_P - a / 360)) + extra;
function _bn_anel(rf, z) = [for (i = [0 : NA_BN - 1]) let(a = i * 360 / NA_BN, r = rf(a)) [r * cos(a), r * sin(a), z]];

// tubo a partir de anéis de fora e de dentro (de baixo para cima)
module bn_tubo(Ro, Ri) {
    Mo = len(Ro); Mi = len(Ri); O = Mo * NA_BN;
    function io(k, i) = k * NA_BN + (i % NA_BN);
    function ii(k, i) = O + k * NA_BN + (i % NA_BN);
    polyhedron(points = concat([for (r = Ro) each r], [for (r = Ri) each r]), faces = concat(
        [for (k = [0 : Mo - 2], i = [0 : NA_BN - 1], f = [[io(k, i), io(k + 1, i), io(k + 1, i + 1)], [io(k, i), io(k + 1, i + 1), io(k, i + 1)]]) f],
        [for (k = [0 : Mi - 2], i = [0 : NA_BN - 1], f = [[ii(k, i), ii(k + 1, i + 1), ii(k + 1, i)], [ii(k, i), ii(k, i + 1), ii(k + 1, i + 1)]]) f],
        [for (i = [0 : NA_BN - 1], f = [[io(Mo - 1, i), ii(Mi - 1, i), ii(Mi - 1, i + 1)], [io(Mo - 1, i), ii(Mi - 1, i + 1), io(Mo - 1, i + 1)]]) f],
        [for (i = [0 : NA_BN - 1], f = [[io(0, i), io(0, i + 1), ii(0, i + 1)], [io(0, i), ii(0, i + 1), ii(0, i)]]) f]));
}
function _bn_dz() = BN_P / 6;

// ── metade (abertura em z = 0, cúpula para cima) com a cinta de rosca fêmea ──
module bn_metade() {
    R = _R(); r = _r(); hb = _hb(); fg = _fg(); rT = _rT();
    rb = rT + fg + 0.8;                       // fora do tubo da rosca
    // casca
    rotate_extrude($fn = 160)
        polygon(concat([for (i = [0 : 40]) let(t = 90 * i / 40) [R * cos(t), R * sin(t)]],
                       [for (i = [40 : -1 : 0]) let(t = 90 * i / 40) [r * cos(t), r * sin(t)]]));
    // cinta: do tubo da rosca até à casca, com o topo chanfrado a 45°
    rotate_extrude($fn = 160) intersection() {
        polygon([[rb - 0.4, 0], [R, 0], [R, hb + R - rb], [rb - 0.4, hb]]);
        circle(r = r + 0.4, $fn = 160);
    }
    // tubo com a rosca fêmea (entrada chanfrada 1 mm em baixo)
    K = ceil(hb / _bn_dz());
    bn_tubo([_bn_anel(function(a) rb, 0), _bn_anel(function(a) rb, hb)],
            [for (k = [0 : K]) let(z = hb * k / K) _bn_anel(function(a) min(rb - 0.2, bn_rosca(a, z, fg) + max(0, 1 - z)), z)]);
}

// ── nome projetado de frente (−y) na casca, centrado a 0,4 R acima do equador ──
module bn_nome() {
    R = _R(); k = _k();
    if (len(_nome()) > 0)
        intersection() {
            difference() { sphere(r = R + _rel(), $fn = 160); sphere(r = R - 0.6, $fn = 160); }
            translate([0, 0, 0.4 * R]) rotate([90, 0, 0]) linear_extrude(height = R + 4)
                text(_nome(), size = 16 * k * _escN(), font = _fonte(), halign = "center", valign = "center");
            translate([-R - 5, -R - 5, 0.5]) cube([2 * R + 10, R + 5, R]);
        }
}

// ── tampa decorativa e argola no topo ──
module bn_argola() {
    R = _R(); rc = max(5, 0.2 * R); hc = max(4, 0.12 * R);
    z0 = sqrt(R * R - rc * rc) - 0.6;
    translate([0, 0, z0]) {
        cylinder(r = rc, h = hc - 0.8, $fn = 64);
        translate([0, 0, hc - 0.8]) cylinder(r1 = rc, r2 = rc - 0.8, h = 0.8, $fn = 64);
        // argola de pé no plano XZ; furo em gota (sem pontes no topo)
        ro = 3.5 + 0.03 * _D(); ri = ro - 2.2;
        translate([0, 0, hc + ri]) rotate([90, 0, 0]) linear_extrude(height = 2.6, center = true)
            difference() {
                circle(r = ro, $fn = 48);
                hull() { circle(r = ri, $fn = 48); translate([0, ri * 1.414]) circle(r = 0.1, $fn = 8); }
            }
    }
}

// metade de cima sem o nome (o nome entra 0,6 mm na casca: tira-se, para as peças do 3MF não se
// sobreporem) — e com o nome, para quem imprime numa cor só
module bn_cima_sem_nome() { difference() { union() { bn_metade(); if (_arg()) bn_argola(); } bn_nome(); } }
module bn_cima()  { bn_metade(); bn_nome(); if (_arg()) bn_argola(); }
module bn_baixo() { bn_metade(); }

// ── anel com rosca macho dos dois lados (de pé, z = 0..Hr), oco ──
module bn_rosca_anel() {
    Hr = _Hr(); K = ceil(Hr / _bn_dz()); rI = _rI();
    bn_tubo([for (k = [0 : K]) let(z = Hr * k / K)
                _bn_anel(function(a) min(bn_rosca(a, z, 0), _rT() - BN_HD - 0.3 + min(z, Hr - z)), z)],
            [_bn_anel(function(a) rI, 0), _bn_anel(function(a) rI, Hr)]);
}

// modo (AMS: uma peça por cor no 3MF, já nas posições finais):
//   "tudo" (omissão) — as 3 peças lado a lado, o nome na metade de cima
//   "metade_cima" (sem o nome) | "nome" | "metade_baixo" | "anel" — cada parte no seu lugar
//   "cima_solta" | "baixo_solta" | "anel_solto" — cada peça sozinha, ao centro (sem AMS, um STL por cor)
module bola_natal() {
    m = _modo(); R = _R(); g = 6;
    pc = [-(R + g / 2), 0, 0]; pb = [R + g / 2, 0, 0]; pa = [0, R + g + _rT(), 0];
    if (m == "cima_solta") bn_cima();
    else if (m == "baixo_solta") bn_baixo();
    else if (m == "anel_solto") bn_rosca_anel();
    else if (m == "metade_cima") translate(pc) bn_cima_sem_nome();
    else if (m == "nome") translate(pc) bn_nome();
    else if (m == "metade_baixo") translate(pb) bn_baixo();
    else if (m == "anel") translate(pa) bn_rosca_anel();
    else { translate(pc) bn_cima(); translate(pb) bn_baixo(); translate(pa) bn_rosca_anel(); }
}
bola_natal();
