import json,re,sys
src_path, bundle_path, out_path = sys.argv[1:4]
src=open(src_path,encoding='utf-8').read()
b=open(bundle_path,encoding='utf-8').read()
m=re.search(r'(<script type="__bundler/template">\n)(.*?)(\n\s*</script>)',b,re.S)
tpl=json.loads(m.group(2))
anchor='<style>\n  body { margin: 0; background: var(--color-bg)'
head=tpl[:tpl.index(anchor)]
rest=src[src.index(anchor):]
rest=re.sub(r'<template id="__bundler_thumbnail".*?</template>','',rest,flags=re.S)
cut=rest.index('</x-dc>')
x,tail=rest[:cut],rest[cut:]
x=re.sub(r'(\s)([a-z]+[A-Z][A-Za-z0-9]*)(\s*=)',lambda mm:mm.group(1)+'sc-camel-'+re.sub(r'[A-Z]',lambda c:'-'+c.group(0).lower(),mm.group(2))+mm.group(3),x)
for real in ['select','table','tbody','thead','tfoot','tr','td','th','caption']:
    x=re.sub(r'(</?)'+real+r'(?=[\s>])',r'\1sc-raw-'+real,x)
x=re.sub(r'<(input|img|br|hr|meta|link)((?:[^>"\']|"[^"]*"|\'[^\']*\')*?)\s*/>',r'<\1\2>',x)
tail=tail.replace("data-dc-script data-props","data-dc-script=\"\" data-props",1)
new=head+x+tail
enc=json.dumps(new,ensure_ascii=False).replace('</','<\\u002F')
out=b[:m.start(2)]+enc+b[m.end(2):]
out=out.replace('<title>Bundled Page</title>','<title>DZHUB</title>',1)
open(out_path,'w',encoding='utf-8').write(out)
print('written',len(out))
