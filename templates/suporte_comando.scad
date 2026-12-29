// ── SUPORTE PARA COMANDO COM NICK ──
// Suporte de secretária para um comando: PS5, Xbox ou universal. Um pé com berço inclinado 20° e
// uma base larga, com uma placa à parte (o nick) que encaixa na frente inclinada da base.
//
// Imprime tudo sem suportes: o suporte de pé e a placa deitada, com o nick para cima.
// Sem AMS, a placa precisa só de uma troca de cor aos 2,4 mm (PLACA_T).
//
// Parâmetros:
//   comando           "PS5" | "Xbox" | "Universal" (cada um tem as suas medidas e o seu encosto)
//   ajuste_largura    mm a somar à largura do berço (entre os punhos)
//   ajuste_espessura  mm a somar ao espaço para a espessura do comando
//   largura_cabo      passagem para o cabo dos auscultadores (mm)
//   nick, fonte, tamanho_nick       placa; esc_nick (0–1) vem do servidor (ajuste_texto)
//   folga             folga da placa no encaixe, de cada lado (mm)
//   modo              "suporte" | "placa" | "nick" | "placa_toda" | "tudo" | "montado" (só para conferir)
// Se mudares as fórmulas, muda também Maker_Pro_Frontend_Prod/lib/suporteComando.ts.

function _n(v, d) = is_num(v) ? v : d;
function _c(v, a, b) = min(max(v, a), b);

function CMD()  = is_undef(comando) ? "PS5" : comando;
function PS5()  = CMD() == "PS5";
function XB()   = CMD() == "Xbox";
function CW()   = _c((PS5() ? 40 : XB() ? 38 : 32) + _c(_n(ajuste_largura, 0), -8, 8), 26, 48);      // berço
function PK()   = _c((PS5() ? 42 : XB() ? 44 : 50) + _c(_n(ajuste_espessura, 0), -8, 10), 34, 60);   // espessura
function LIP()  = PS5() || XB() ? 12 : 14;   // altura do apoio da frente
function BH()   = PS5() || XB() ? 52 : 48;   // altura do encosto
function CB()   = _c(_n(largura_cabo, 15), 10, 18);
function FO()   = _c(_n(folga, 0.25), 0.1, 0.5);
function NICK() = is_undef(nick) ? "NICK" : nick;
function FONTE()= is_undef(fonte) ? "Open Sans" : fonte;
function TS()   = _c(_n(tamanho_nick, 10), 5, 12) * _c(_n(esc_nick, 1), 0.05, 1);
function MODO() = is_undef(modo) ? "tudo" : modo;

SZ = 78;  SY = 12;  LEAN = 20;      // onde o comando pousa (z, y) e inclinação do encosto
PLACA_W = 76;  PLACA_H = 18;  PLACA_T = 2.4;  RELEVO = 0.8;
ENC = 2;                            // profundidade do encaixe da placa
// frente inclinada da base: do ponto FA ao ponto FB (y, z)
FA = [-46, 4];  FB = [-30, 23];
INC = atan2(FB[1] - FA[1], FB[0] - FA[0]);   // ≈ 49,9°

// ---------- 2D ----------
// ponto do berço: f para a frente e u para cima, já inclinado
function lado(f, u) = [SY - f * cos(LEAN) + u * sin(LEAN), SZ + f * sin(LEAN) + u * cos(LEAN)];

// polígono com os cantos arredondados (um raio por ponto; 8 passos por canto)
function _u(v) = v / norm(v);
function _canto(a, p, b, r) = r <= 0 || norm(_u(a - p) + _u(b - p)) < 0.01 ? [p] :   // (pontos em linha: nada a arredondar)
    let(d1 = _u(a - p), d2 = _u(b - p), h = acos(_c(d1 * d2, -1, 1)) / 2,
        c = p + _u(d1 + d2) * r / sin(h), t1 = p + d1 * r / tan(h), t2 = p + d2 * r / tan(h),
        a1 = atan2(t1[1] - c[1], t1[0] - c[0]), a2 = atan2(t2[1] - c[1], t2[0] - c[0]),
        da = ((a2 - a1 + 540) % 360) - 180)
    [for (i = [0:8]) c + r * [cos(a1 + da * i / 8), sin(a1 + da * i / 8)]];
function arred(P, R) = let(n = len(P)) [for (i = [0:n - 1]) each _canto(P[(i + n - 1) % n], P[i], P[(i + 1) % n], R[i])];

// vista de lado (y, z)
function perfil() = arred(
    [[-16, 6], [30, 6], [23, 46], lado(-8, BH() - 2), lado(-1, BH()), lado(0, 0), lado(PK(), 0), lado(PK(), LIP()), lado(PK() + 5, LIP() - 1), lado(PK() + 6, -5), [-7, SZ - 28]],
    [0, 0, 14, 3, 2.5, 4, 4, 2, 2, 4, 12]);
function passagem() = arred([lado(14, 80), lado(14, 0), [-9, SZ - 22], [-80, SZ - 22], [-80, 180]], [0, 5, 5, 0, 0]);
BASE = [[-46, 0], [62, 0], [62, 7], [54, 12], [-14, 12], [-26, 23], [-30, 23], [-46, 4]];
PLANTA = [[-42, -46], [42, -46], [50, -38], [50, 44], [32, 62], [-32, 62], [-50, 44], [-50, -38]];

// curva suave (Catmull-Rom) da silhueta do modelo PS5, só o lado direito
function _cr(a, b, c, d, t) = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
function curva(P) = let(n = len(P), Q = concat([2 * P[0] - P[1]], P, [2 * P[n - 1] - P[n - 2]]))
    concat([for (i = [0:n - 2], k = [0:7]) _cr(Q[i], Q[i + 1], Q[i + 2], Q[i + 3], k / 8)], [P[n - 1]]);
// vista de frente (x, z), lado direito, de baixo para cima
function meia_frente() = let(m = CW() / 2)
    PS5() ? concat(curva([[25, 0], [17, 22], [14, 46], [m - 1, SZ - 6], [m, SZ + 12]]), [[m - 3, 170]]) :
    XB()  ? [[26, 0], [14, 40], [m, SZ - 8], [m, SZ + 24], [m - 9, SZ + 56]] :
            let(P = [[24, 0], [13, 36], [m, SZ - 6], [m, 170]])
            [for (i = [0:3]) each i == 1 ? _canto(P[0], P[1], P[2], 30) : i == 2 ? _canto(P[1], P[2], P[3], 10) : [P[i]]];
module frente() {
    d = meia_frente(); n = len(d);
    difference() {
        polygon(concat(d, [for (i = [n - 1:-1:0]) [-d[i][0], d[i][1]]]));
        marca_encosto();
    }
}
// o recorte do encosto é o que distingue cada modelo
module marca_encosto() {
    if (PS5()) hull() for (z = [SZ + 30, SZ + 90]) translate([0, z]) circle(d = 13, $fn = 48);
    else if (XB()) { k = min(0, (CW() - 38) / 2); a = 4 + k / 2; b = 14 + 2 * k; polygon([[-a, SZ + 32], [a, SZ + 32], [b, SZ + 70], [-b, SZ + 70]]); }
    else translate([0, SZ + 27]) rotate(30) circle(d = 17 / cos(30), $fn = 6);
}

// ---------- volumes ----------
module em_x(l) { translate([-l / 2, 0, 0]) rotate([90, 0, 90]) linear_extrude(l) children(); }        // (y,z) → extrude em x, centrado
module em_y()  { translate([0, 150, 0]) rotate([90, 0, 0]) linear_extrude(300) children(); }           // (x,z) → extrude em y
module na_frente(prof) { translate([0, (FA[0] + FB[0]) / 2, (FA[1] + FB[1]) / 2]) rotate([INC, 0, 0]) translate([0, 0, -prof]) children(); }

module pe() {
    difference() {
        intersection() { em_x(100) polygon(perfil()); em_y() frente(); }
        em_x(CB()) polygon(passagem());
    }
}
module base() {
    difference() {
        intersection() { em_x(100) polygon(BASE); translate([0, 0, -1]) linear_extrude(30) polygon(PLANTA); }
        na_frente(ENC) linear_extrude(20) {
            offset(r = FO()) placa2d();
            hull() for (x = [36, 40]) translate([x, 0]) circle(d = 8, $fn = 32);    // para a unha levantar a placa
        }
    }
}
module suporte() { pe(); base(); }

module placa2d() { offset(r = 2, $fn = 32) square([PLACA_W - 4, PLACA_H - 4], center = true); }
module placa() { linear_extrude(PLACA_T) placa2d(); }
module nick3d() {
    if (len(NICK()) > 0) translate([0, 0, PLACA_T]) linear_extrude(RELEVO)
        text(NICK(), size = TS(), font = FONTE(), halign = "center", valign = "center");
}
module na_mesa() { translate([0, -46 - PLACA_H / 2 - 8, 0]) children(); }

if (MODO() == "suporte") suporte();
else if (MODO() == "placa") na_mesa() placa();
else if (MODO() == "nick") na_mesa() nick3d();
else if (MODO() == "placa_toda") na_mesa() { placa(); nick3d(); }
else if (MODO() == "montado") { suporte(); na_frente(ENC) { placa(); nick3d(); } }
else { suporte(); na_mesa() { placa(); nick3d(); } }
