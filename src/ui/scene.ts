// Hand-built SVG western street at sunset. No external assets.
// Figures are drawn facing right in a 100x200 local box (feet at y=200).

type Figure = "drifter" | "ash";

function gunArm(id: string) {
  // Pivot at the shoulder (60,56). At rest the arm hangs to the holstered revolver;
  // CSS rotates it up to aim when the duelist draws.
  return `<g class="gun-arm" id="${id}-arm">
    <path d="M56 52 C62 50 66 54 66 60 L71 96 C71 100 65 101 64 97 L57 62 Z"/>
    <path d="M63 95 C66 92 72 93 73 97 L72 103 C70 106 65 106 63 103 Z"/>
    <path class="revolver" d="M66 100 L71 100 L71.5 126 L68.5 126 Z M65 101 L72 101 L73 108 L64 108 Z"/>
    <g transform="translate(70 129)"><g class="muzzle"><path d="M0 0 L-9 22 L0 14 L4 34 L7 13 L18 20 L8 3 Z" fill="#ffe7a8"/><circle r="7" fill="#fff6d6"/></g></g>
  </g>`;
}

function figure(kind: Figure, id: string) {
  const hat = kind === "ash"
    ? `<path d="M18 31 C30 25 70 25 84 31 C70 37 30 37 18 31 Z"/><path d="M35 30 C35 18 40 11 50 10 C60 11 65 18 65 30 Z"/><path class="band" d="M35 27 L65 27 L65 30 L35 30 Z"/>`
    : `<path d="M20 31 C26 27 34 28 50 28 C66 28 74 27 82 31 C74 36 28 36 20 31 Z"/><path d="M37 30 L39 15 C44 11 48 15 50 13 C52 15 56 11 61 15 L63 30 Z"/>`;
  const coat = kind === "ash"
    // Poncho silhouette
    ? `<path d="M40 52 C46 48 56 48 62 52 L80 102 C72 108 30 108 22 102 Z"/>`
    // Long duster with a split tail
    : `<path d="M39 52 C46 48 56 48 62 52 L66 96 L76 156 C70 158 62 157 57 153 L52 118 L48 118 L43 153 C38 157 30 158 24 156 L34 96 Z"/>`;
  return `<g class="figure figure-${kind}" id="${id}">
    <g class="body">
      ${hat}
      <path d="M44 32 C44 26 56 26 57 32 L58 40 L61 42 L58 44 C57 49 53 51 50 51 C46 51 43 47 43 42 Z"/>
      <path d="M45 48 L56 48 L57 55 L44 55 Z"/>
      <path d="M41 140 L37 191 L33 194 L33 199 L49 199 L49 193 L50 150 L53 193 L53 199 L71 199 L69 194 L64 191 L61 140 Z"/>
      ${coat}
      <path d="M38 102 L64 102 L66 108 L36 108 Z" class="belt"/>
      <path d="M44 54 C38 56 36 60 35 66 L31 100 C31 104 37 104 37 100 L42 68 Z"/>
    </g>
    ${gunArm(id)}
  </g>`;
}

function town() {
  // False-front buildings along the far end of the street, plus water tower and windmill.
  const b = (x: number, w: number, h: number, step = 0) => `<path d="M${x} 560 L${x} ${560 - h} ${step ? `L${x + w * .2} ${560 - h} L${x + w * .2} ${560 - h - step} L${x + w * .8} ${560 - h - step} L${x + w * .8} ${560 - h}` : ""} L${x + w} ${560 - h} L${x + w} 560 Z"/>`;
  return `<g class="town">
    ${b(470, 60, 46, 10)}${b(534, 44, 34)}${b(582, 70, 58, 12)}${b(656, 36, 30)}${b(696, 54, 44, 8)}
    ${b(850, 52, 40, 8)}${b(906, 66, 56, 14)}${b(976, 40, 32)}${b(1020, 70, 48, 10)}${b(1094, 44, 36)}
    <path d="M1160 560 L1166 492 L1170 492 L1174 560 Z M1196 560 L1190 492 L1186 492 L1182 560 Z M1158 492 L1198 492 L1194 466 C1186 460 1170 460 1162 466 Z M1166 520 L1190 520 L1190 523 L1166 523 Z"/>
    <path d="M400 560 L404 500 L408 500 L412 560 Z"/>
    <g class="windmill" transform="translate(406 498)"><path d="M-2 -2 L-26 -8 L-26 -4 Z M2 -2 L8 -26 L4 -26 Z M2 2 L26 8 L26 4 Z M-2 2 L-8 26 L-4 26 Z"/></g>
    <path d="M760 560 L760 532 L766 532 L766 520 L772 520 L772 532 L790 532 L790 560 Z"/>
  </g>`;
}

export function westernScene(variant: "title" | "duel", extra = "") {
  const duel = variant === "duel";
  const sunY = duel ? 520 : 545;
  const sunR = duel ? 120 : 175;
  const figures = duel
    ? `<g class="duelist duelist-player" transform="translate(560 548) scale(1.35)">${figure("drifter", "player")}</g>
       <g class="duelist duelist-rival" transform="translate(1040 548) scale(-1.35 1.35)">${figure("ash", "rival")}</g>`
    : `<g class="title-pair-wide"><ellipse cx="420" cy="868" rx="110" ry="12" fill="#000" opacity=".5"/><ellipse cx="1180" cy="868" rx="110" ry="12" fill="#000" opacity=".5"/>
       <g class="duelist duelist-title" transform="translate(340 560) scale(1.55)">${figure("drifter", "tplayer")}</g>
       <g class="duelist duelist-title" transform="translate(1260 560) scale(-1.55 1.55)">${figure("ash", "trival")}</g></g>
       <g class="title-pair-narrow"><ellipse cx="682" cy="561" rx="40" ry="5" fill="#000" opacity=".5"/><ellipse cx="918" cy="561" rx="40" ry="5" fill="#000" opacity=".5"/>
       <g class="duelist duelist-title" transform="translate(640 440) scale(.6)">${figure("drifter", "nplayer")}</g>
       <g class="duelist duelist-title" transform="translate(960 440) scale(-.6 .6)">${figure("ash", "nrival")}</g></g>`;
  return `<svg class="scene scene-${variant}" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="sky-${variant}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#140c14"/><stop offset=".34" stop-color="#3a1a1c"/><stop offset=".55" stop-color="#8a3a1f"/><stop offset=".64" stop-color="#d4682a"/><stop offset=".68" stop-color="#f0a24a"/>
      </linearGradient>
      <radialGradient id="sun-${variant}"><stop offset="0" stop-color="#fff1c9"/><stop offset=".6" stop-color="#ffc56a"/><stop offset="1" stop-color="#f08a3a"/></radialGradient>
      <radialGradient id="glow-${variant}"><stop offset="0" stop-color="#ffb35c" stop-opacity=".55"/><stop offset="1" stop-color="#ffb35c" stop-opacity="0"/></radialGradient>
      <linearGradient id="ground-${variant}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b1d14"/><stop offset=".4" stop-color="#1f100c"/><stop offset="1" stop-color="#0b0606"/></linearGradient>
      <linearGradient id="road-${variant}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a3a1e"/><stop offset=".35" stop-color="#3e1e13"/><stop offset="1" stop-color="#1a0d0a"/></linearGradient>
      <filter id="grain-${variant}"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .5 0"/></filter>
    </defs>
    <rect width="1600" height="620" fill="url(#sky-${variant})"/>
    <g class="stars">${Array.from({ length: 34 }, (_, i) => `<circle cx="${(i * 467) % 1600}" cy="${(i * 131) % 230 + 10}" r="${i % 3 ? 1 : 1.6}"/>`).join("")}</g>
    <circle class="sun-glow" cx="800" cy="${sunY}" r="${sunR * 3}" fill="url(#glow-${variant})"/>
    <circle class="sun" cx="800" cy="${sunY}" r="${sunR}" fill="url(#sun-${variant})"/>
    <g class="sun-bands" fill="#d4682a" opacity=".55"><rect x="600" y="${sunY + 18}" width="400" height="4"/><rect x="600" y="${sunY + 40}" width="400" height="7"/><rect x="600" y="${sunY + 66}" width="400" height="10"/></g>
    <g class="clouds" fill="#5a2620" opacity=".75"><path d="M120 300 C190 286 300 290 380 298 C330 306 200 308 120 300 Z"/><path d="M1080 250 C1170 236 1330 240 1460 250 C1350 260 1170 260 1080 250 Z"/><path d="M880 340 C930 332 1010 333 1060 338 C1010 344 930 344 880 340 Z"/></g>
    <path class="mesa-far" fill="#4a1f1a" d="M0 560 L0 470 L90 470 L110 440 L230 440 L250 470 L330 480 L420 520 L520 530 L600 560 Z M1600 560 L1600 430 L1520 430 L1500 400 L1380 400 L1362 432 L1280 448 L1240 500 L1120 530 L1050 560 Z"/>
    <path class="mesa-near" fill="#2a120f" d="M0 560 L0 520 L140 512 L200 530 L300 540 L380 560 Z M1600 560 L1600 500 L1470 494 L1420 520 L1310 540 L1240 560 Z"/>
    <g fill="#1b0c0a">${town()}</g>
    <rect y="558" width="1600" height="342" fill="url(#ground-${variant})"/>
    <path class="road" d="M770 560 L830 560 L1300 900 L300 900 Z" fill="url(#road-${variant})"/>
    <path d="M780 560 L700 900 M820 560 L900 900" stroke="#9a4a24" stroke-opacity=".18" stroke-width="3" fill="none"/>
    <g fill="#120807"><path d="M0 640 L60 610 L70 612 L90 640 Z M1600 660 L1540 624 L1528 626 L1500 660 Z"/><path d="M180 620 L184 580 L188 580 L190 620 Z M176 596 L168 592 L168 584 L172 584 L172 590 L178 592 Z M190 600 L198 596 L198 586 L194 586 L194 594 L188 596 Z"/>
      <path d="M1380 618 L1384 562 L1390 562 L1392 618 Z M1378 588 L1366 584 L1366 572 L1372 572 L1372 580 L1380 582 Z M1392 596 L1404 590 L1404 576 L1398 576 L1398 586 L1390 590 Z"/>
      <path d="M90 900 L130 780 L140 780 L150 900 Z M120 800 L60 790 L60 784 L124 790 Z M60 790 L58 820 L66 820 L66 790 Z"/>
      <path d="M1480 900 L1490 760 L1500 760 L1512 900 Z M1450 780 L1540 776 L1540 784 L1450 788 Z"/>
    </g>
    <ellipse class="shadow shadow-player" cx="${duel ? 640 : 0}" cy="${duel ? 818 : 0}" rx="${duel ? 90 : 0}" ry="10" fill="#000" opacity=".45"/>
    <ellipse class="shadow shadow-rival" cx="${duel ? 960 : 0}" cy="${duel ? 818 : 0}" rx="${duel ? 90 : 0}" ry="10" fill="#000" opacity=".45"/>
    <g fill="#0d0605">${figures}</g>
    <g class="tumbleweed" fill="none" stroke="#2a140e" stroke-width="2.4"><circle r="22"/><path d="M-18 -8 C-4 -22 14 -14 18 4 C10 20 -12 18 -16 2 C-8 -12 8 -10 10 2 C4 12 -6 10 -6 0"/><path d="M-20 6 C-6 14 8 -2 20 -6"/></g>
    <g class="dust">${Array.from({ length: 14 }, (_, i) => `<circle cx="${(i * 233) % 1600}" cy="${640 + (i * 53) % 220}" r="${2 + (i % 4)}" style="--d:${6 + (i % 5) * 2}s;--delay:-${i * .9}s"/>`).join("")}</g>
    <rect width="1600" height="900" filter="url(#grain-${variant})" opacity=".35"/>
    ${extra}
  </svg>`;
}
