"""Генератор мультяшного пейзажа DZHUB (SVG 1600x900). Пишет tools/scene.svg."""
import random, sys

W, H = 1600, 900
rnd = random.Random(7)
out = []
a = out.append

a(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMax slice">')
a('<defs>')
a('<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">'
  '<stop offset="0" stop-color="#a7c4dc"/><stop offset=".38" stop-color="#d3dbe2"/>'
  '<stop offset=".62" stop-color="#f1dcc6"/><stop offset=".78" stop-color="#f6cfa8"/><stop offset="1" stop-color="#f3c08f"/></linearGradient>')
a('<radialGradient id="sun" cx="1040" cy="560" r="560" gradientUnits="userSpaceOnUse">'
  '<stop offset="0" stop-color="#fff4dc" stop-opacity=".95"/><stop offset=".35" stop-color="#ffe2b8" stop-opacity=".55"/>'
  '<stop offset="1" stop-color="#ffd9a8" stop-opacity="0"/></radialGradient>')
a('<linearGradient id="far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#aab3cc"/><stop offset="1" stop-color="#dcd0cc"/></linearGradient>')
a('<linearGradient id="cliffS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8f93a8"/><stop offset="1" stop-color="#a7a4b0"/></linearGradient>')
a('<linearGradient id="cliffL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3d9bb"/><stop offset="1" stop-color="#d9b896"/></linearGradient>')
a('<linearGradient id="mtnR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b6a7b5"/><stop offset="1" stop-color="#d7c2b8"/></linearGradient>')
a('<linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbe6cf" stop-opacity="0"/>'
  '<stop offset=".5" stop-color="#fbe6cf" stop-opacity=".55"/><stop offset="1" stop-color="#fbe6cf" stop-opacity="0"/></linearGradient>')
a('<linearGradient id="h1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#a9b874"/><stop offset=".6" stop-color="#c8c47c"/><stop offset="1" stop-color="#b8b678"/></linearGradient>')
a('<linearGradient id="h2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7fa05a"/><stop offset=".55" stop-color="#b3b862"/><stop offset="1" stop-color="#8fa55c"/></linearGradient>')
a('<linearGradient id="h3" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5f8c47"/><stop offset=".6" stop-color="#8eaa52"/><stop offset="1" stop-color="#6a9049"/></linearGradient>')
a('<linearGradient id="h4" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b8a43"/><stop offset="1" stop-color="#355e2e"/></linearGradient>')
a('<radialGradient id="vig" cx="800" cy="430" r="980" gradientUnits="userSpaceOnUse">'
  '<stop offset=".55" stop-color="#1c2333" stop-opacity="0"/><stop offset="1" stop-color="#1c2333" stop-opacity=".28"/></radialGradient>')
a('</defs>')

# небо и солнце
a(f'<rect width="{W}" height="{H}" fill="url(#sky)"/>')
a(f'<rect width="{W}" height="{H}" fill="url(#sun)"/>')
# облака — мягкие овалы
for cx, cy, s, op in [(300, 150, 1.0, .55), (760, 95, .7, .45), (1290, 175, 1.15, .5), (1500, 90, .6, .35)]:
    a(f'<g fill="#ffffff" opacity="{op}">'
      f'<ellipse cx="{cx}" cy="{cy}" rx="{int(90*s)}" ry="{int(22*s)}"/>'
      f'<ellipse cx="{cx-int(30*s)}" cy="{cy-int(14*s)}" rx="{int(42*s)}" ry="{int(22*s)}"/>'
      f'<ellipse cx="{cx+int(26*s)}" cy="{cy-int(20*s)}" rx="{int(50*s)}" ry="{int(28*s)}"/></g>')

# дальний хребет
a('<path fill="url(#far)" d="M0 520 L120 470 L210 495 L330 430 L450 480 L560 440 L680 500 L800 455 L930 505 '
  'L1050 470 L1160 510 L1260 455 L1380 490 L1480 440 L1600 480 L1600 640 L0 640Z"/>')
# правая гора
a('<path fill="url(#mtnR)" d="M1040 600 L1180 470 L1250 430 L1330 360 L1400 390 L1470 340 L1600 410 L1600 640 L1040 640Z"/>')
a('<path fill="#f1d7bf" opacity=".7" d="M1330 360 L1350 420 L1300 470 L1250 430Z M1470 340 L1490 400 L1440 440 L1400 390Z"/>')
# левая скала (силуэт + освещённая грань)
a('<path fill="url(#cliffS)" d="M0 600 L0 250 L60 200 L120 150 L170 120 L215 135 L250 190 L300 260 L340 360 L390 450 L450 540 L520 600Z"/>')
a('<path fill="url(#cliffL)" d="M170 120 L215 135 L250 190 L300 260 L340 360 L390 450 L450 540 L380 560 L330 470 L280 380 L230 280 L190 200Z"/>')
a('<path fill="#ffffff" opacity=".18" d="M215 135 L250 190 L240 230 L205 170Z M300 260 L340 360 L320 380 L290 300Z"/>')
# дымка над горизонтом
a('<rect x="0" y="470" width="1600" height="200" fill="url(#haze)"/>')

# холмы
a('<path fill="url(#h1)" d="M0 610 C220 560 420 600 620 590 C860 578 1040 545 1260 570 C1420 588 1520 560 1600 570 L1600 900 L0 900Z"/>')
a('<path fill="url(#h2)" d="M0 650 C180 610 330 630 470 660 C640 696 820 640 1010 625 C1200 610 1380 650 1600 620 L1600 900 L0 900Z"/>')

# домик слева на холме
a('<g transform="translate(120 600)">'
  '<path fill="#cfc2b3" d="M70 30 L150 30 L150 78 L70 78Z"/>'
  '<path fill="#efe6da" d="M0 34 L70 30 L70 78 L0 80Z"/>'
  '<path fill="#454b5a" d="M-10 38 L40 4 L80 30 L160 26 L160 34 L76 38 L40 12 L-4 42Z"/>'
  '<path fill="#5a6072" d="M40 4 L120 0 L160 26 L80 30Z"/>'
  '<rect x="22" y="48" width="14" height="16" rx="2" fill="#7c6a55"/>'
  '<rect x="98" y="44" width="16" height="14" rx="2" fill="#a99886"/></g>')

def tree(x, y, s, dark='#4b723a', mid='#62893f', light='#8eae56'):
    t = f'<g transform="translate({x} {y}) scale({s})">'
    t += '<path fill="#5b4330" d="M-5 0 L5 0 L4 -40 L-4 -40Z"/>'
    t += f'<circle cx="0" cy="-70" r="40" fill="{dark}"/><circle cx="-28" cy="-52" r="26" fill="{dark}"/>'
    t += f'<circle cx="28" cy="-55" r="28" fill="{mid}"/><circle cx="10" cy="-90" r="28" fill="{mid}"/>'
    t += f'<circle cx="24" cy="-78" r="18" fill="{light}" opacity=".85"/><circle cx="34" cy="-56" r="12" fill="{light}" opacity=".7"/>'
    t += '</g>'
    return t

a(tree(445, 662, .8))
a(tree(490, 670, .55, '#557a3c', '#6a8f45', '#94b15a'))
a(tree(1235, 640, 1.25))
a(tree(1385, 618, .6, '#5a7d40', '#6f9246', '#a0b75e'))

a('<path fill="url(#h3)" d="M0 720 C260 680 470 700 700 730 C900 756 1100 700 1300 690 C1440 684 1540 700 1600 690 L1600 900 L0 900Z"/>')
# тропинка
a('<path fill="#d9c08f" opacity=".55" d="M880 900 C860 840 900 800 980 760 C1040 732 1100 718 1150 710 C1110 726 1040 750 990 790 C940 830 930 870 960 900Z"/>')
# камни
for cx, cy, rx in [(1460, 745, 22), (1500, 760, 14), (1090, 728, 10), (320, 742, 12)]:
    a(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{int(rx*.55)}" fill="#c9c6bd"/>'
      f'<ellipse cx="{cx-rx//4}" cy="{cy-rx//6}" rx="{int(rx*.6)}" ry="{int(rx*.3)}" fill="#e7e2d6"/>')

a('<path fill="url(#h4)" d="M0 790 C240 760 520 775 800 800 C1080 826 1340 770 1600 780 L1600 900 L0 900Z"/>')

# трава и цветы на переднем плане (перспектива: ниже — крупнее)
cols = ['#f2803a', '#f59a4a', '#ff7a3d', '#ffffff', '#fff3e0', '#b8a2e8', '#9d88dc', '#c9b6f0', '#ffd27a']
blades = []
for _ in range(260):
    x = rnd.uniform(0, W); y = rnd.uniform(790, 905)
    k = (y - 780) / 120
    h = 10 + 26 * k; lean = rnd.uniform(-6, 6) * k
    blades.append(f'M{x:.0f} {y:.0f}q{lean:.0f} {-h*.6:.0f} {lean*1.6:.0f} {-h:.0f}')
a(f'<path d="{" ".join(blades)}" stroke="#2f5a2a" stroke-width="2" fill="none" stroke-linecap="round" opacity=".55"/>')
flowers = []
for _ in range(420):
    y = 800 + (rnd.random() ** 0.7) * 110
    x = rnd.uniform(-10, W + 10)
    k = (y - 790) / 120
    r = 1.6 + 6.5 * k * k + rnd.uniform(0, 1.2)
    c = rnd.choice(cols)
    flowers.append((y, f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r:.1f}" fill="{c}"/>'))
# средний план: мелкие точки на холмах
for _ in range(160):
    x = rnd.uniform(0, W); y = rnd.uniform(712, 795)
    flowers.append((y, f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{rnd.uniform(1, 2.2):.1f}" fill="{rnd.choice(cols)}" opacity=".85"/>'))
for _, f in sorted(flowers):
    a(f)

# лёгкая виньетка — «кино», но не тяжело
a(f'<rect width="{W}" height="{H}" fill="url(#vig)"/>')
a('</svg>')

svg = ''.join(out)
open(sys.argv[1] if len(sys.argv) > 1 else 'scene.svg', 'w').write(svg)
print(len(svg))
