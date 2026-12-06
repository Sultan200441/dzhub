"""Вставляет tools/theme.css (+ сцену base64) в <style> исходника DZHUB. Повторный запуск заменяет блок."""
import base64, re, sys
src, css_path, svg_path = sys.argv[1:4]
s = open(src, encoding='utf-8').read()
css = open(css_path, encoding='utf-8').read()
svg = open(svg_path, 'rb').read()
css = css.replace('__SCENE__', base64.b64encode(svg).decode())
FONT = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap" />'
if '/* dz-theme:start' in s:
    s = re.sub(r'  /\* dz-theme:start.*?/\* dz-theme:end \*/\n', lambda m: css, s, count=1, flags=re.S)
else:
    anchor = "  button:focus-visible, label:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }\n</style>\n"
    assert s.count(anchor) == 1
    s = s.replace(anchor, anchor.replace('</style>\n', '') + css + '</style>\n' + FONT + '\n')
open(src, 'w', encoding='utf-8').write(s)
print('ok', len(s))
