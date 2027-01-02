"""Build a standalone, character-free preview using only this checkout."""
from pathlib import Path
import hashlib
import json
from movement.format import ROOT, read, rig_info, fit_sparse, KEY_COUNTS

def text(path):
    return (ROOT/path).read_text(encoding="utf-8")

def main():
    cards = []
    for meta in read(ROOT/'examples/index.json'):
        track = read(ROOT/meta['path'])
        entry = dict(meta)
        if meta['solver']=='poses':
            entry['cards'] = {n:fit_sparse(track,n) for n in KEY_COUNTS}
            entry['props'] = track.get('props',{})
        else:
            entry['track'] = track
        cards.append(entry)
    data = dict(entries=cards, rig=rig_info(), model=read(ROOT/'model/synthetic.json') if any(x.get('cards') for x in cards) else None,
                cuttingShaders=read(ROOT/'viewer/cutting-shaders.json'),
                asset=read(ROOT/'viewer/character.json'),
                locales=read(ROOT/'viewer/locales.json'),
                terms=dict(ja=text('licenses/AJIAN-CHARACTER.ja.md'),en=text('licenses/AJIAN-CHARACTER.md'),zh=text('licenses/AJIAN-CHARACTER.zh-CN.md')))
    # Ignore UI language and line ending changes. Renew consent when the terms change.
    terms = json.dumps([data['asset']['license'], data['terms']], sort_keys=True)
    data['agreementId'] = hashlib.sha256(terms.encode()).hexdigest()
    js = ['const LIBRARY='+json.dumps(data,separators=(',',':'),allow_nan=False).replace('</','<\\/')+';']
    for script in ['runtime/dense.js','runtime/sparse.js','viewer/geometry.js','viewer/actor.js','viewer/cutting.js','viewer/stage.js','viewer/studio.js']:
        js.append(text(script))
    body='\n;\n'.join(js)
    if '</script' in body.lower():raise ValueError('Unexpected script end')
    html=text('viewer/template.html').replace('/*STYLES*/',text('viewer/studio.css')).replace('/*BUNDLE*/',body)
    (ROOT/'index.html').write_text(html, encoding='utf-8', newline='\n')
    print('Built index.html with',len(cards),'examples')

if __name__=='__main__':
    main()
