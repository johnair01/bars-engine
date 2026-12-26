"""Generate an open-rig motion from a scene, a pose sequence or a curated example."""
import argparse
import json
import os
from pathlib import Path
import subprocess

from movement.format import (ROOT, DEFAULT_KEYS, KEY_COUNTS, read, rows, fit_sparse,
                             gait, rig_info)
from movement.export import bvh, transfer


def rebuild(track, keys=DEFAULT_KEYS, fps=60):
    card = fit_sparse(track, keys)
    packet = dict(mode='6.3', rig=rig_info(), card=card, fps=fps)
    cmd = [os.environ.get('AJIAN_NODE', 'node'), str(ROOT/'runtime/render.js'),
           str(ROOT/'model/synthetic.json')]
    poses = json.loads(subprocess.check_output(cmd, input=json.dumps(packet, allow_nan=False).encode()))
    result = dict(duration=card['duration'], poses=rows(poses), controller='6.3',
                  inputTicks=card['grid'])
    if 'props' in track:
        result['props'] = track['props']
    return result


def main():
    catalog = {e['id']: e for e in read(ROOT/'examples/index.json')}
    p = argparse.ArgumentParser(description=__doc__)
    source = p.add_mutually_exclusive_group(required=True)
    source.add_argument('--example', choices=tuple(catalog))
    source.add_argument('--input', type=Path, help='Neutral skeleton clip or an explicitly timed card')
    source.add_argument('--scene', type=Path, help='Timed event recipe')
    source.add_argument('--list', action='store_true')
    p.add_argument('--keys', type=int, choices=KEY_COUNTS, help='Key pose count for stationary motions (default 21)')
    p.add_argument('--speed', type=float, help='Walking or running speed in m/s')
    p.add_argument('--seconds', type=float, help='Gait duration in seconds')
    p.add_argument('--vrm', type=Path, help='Experimental retarget to a user-owned VRM. Use a new .npz output.')
    p.add_argument('--avoidance', type=float, default=None, help='VRM skirt clearance gain from 0 to 1')
    p.add_argument('--out', type=Path, help='Write a new .json or .bvh file (or .npz for VRM)')
    args = p.parse_args()
    if args.list:
        for key, e in catalog.items():
            print(str(e['number']).zfill(2), key.ljust(15), e['solver'].ljust(7), e['title'])
        return
    path = args.out
    if args.vrm:
        if not path or path.suffix.lower()!='.npz':p.error('VRM output requires .npz')
        if args.avoidance is not None and not 0<=args.avoidance<=1:p.error('Avoidance must be in [0,1]')
    elif args.avoidance is not None:p.error('--avoidance requires --vrm')
    elif not path or path.suffix.lower() not in ('.json','.bvh'):
        p.error('Select a new output file ending in .json or .bvh')
    if path.exists():
        p.error('Choose an unused output path')
    e = catalog.get(args.example)
    solver = e['solver'] if e else 'poses'
    if solver != 'gait' and (args.speed is not None or args.seconds is not None):
        p.error('Speed and duration apply to gait controllers')
    if solver != 'poses' and args.keys is not None:
        p.error('Key count applies only to planted-foot reconstructions')
    if solver == 'gait':
        result = gait(args.example,args.speed,args.seconds)
        result['controller'] = 'coordinated-run' if args.example == 'run' else args.example
    elif solver == 'clip':
        result = read(ROOT/e['path'])
        result['controller'] = 'template'
    else:
        if args.scene:
            from movement.compose import author
            scene = read(args.scene)
            track = author(scene)
        else:
            track = read(args.input if args.input else ROOT/e['path'])
        if 'grid' in track and args.keys is not None:
            p.error('The explicit input grid already specifies the key count')
        if args.scene and any(ev['kind']=='walk' for ev in scene['events']):
            if args.keys is not None:p.error('A walking scene runs on its own controller')
            result = dict(track, controller='walking-scene')
        else:
            result = rebuild(track,args.keys or DEFAULT_KEYS)
    path.parent.mkdir(exist_ok=True,parents=True)
    if args.vrm:
        transfer(path,result,args.vrm,1.0 if args.avoidance is None else args.avoidance)
    elif path.suffix.lower()=='.bvh':
        bvh(path,result)
    else:
        with path.open('x',encoding='utf8') as f:
            json.dump(result,f,allow_nan=False,separators=(',',':'))
    print(result['controller'], len(result['poses']), 'frames,', len(result.get('inputTicks',[])), 'key poses')

if __name__=='__main__':
    main()
