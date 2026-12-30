#!/usr/bin/env python3
"""Copy the first slice of Booca All Sports into public/booca-animation-bench-001/.

Usage: python3 tools/booca-bench/prepare.py /path/to/booca-all-sports

It copies the 66-bone figure, its colour texture, the licence files and a short
curated list of motion clips. It reads app/a/daten.json and app/a/en.json and
writes data/motions.json with the sport, the motion name in English, the trust
label (same rule as app/js/stand.js) and the clip file. It writes bone-map.json
from the 66 bones in app/a/muskel/muskel.glb and the 78-bone Commons rig.

Booca All Sports: code Apache 2.0; motions, muscle data and figure CC BY 4.0.
Credit line: "Motions and muscle data: Booca All Sports, booca.org, CC BY 4.0".
"""
import json, shutil, struct, sys
from pathlib import Path

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/tmp/clone/booca-all-sports')
OUT = Path(__file__).resolve().parents[2] / 'public' / 'booca-animation-bench-001'

# Curated first slice: 4 Verified, 4 Partly backed, 4 Calculated. No equipment
# (ding is empty in every clip), 0.5 to 4 s each.
MOTIONS = ['sprint', 'fit_knielauf', 'tk_dollyo', 'la_wende',
           'ka_gedan', 'judo', 'kf_schmetterling', 'fit_burpee',
           'ta_salsa', 'ta_pirouette', 'ju_rad', 'ba_jete']

LABELS = {3: 'Verified', 2: 'Partly backed', 1: 'Calculated'}

# The 78 bone names of the Commons Village Tripo rig (vsix-*, player, Wendell).
TARGET_BONES = ["BoneRoot", "Hip", "Pelvis", "L_Thigh", "L_Calf", "L_Foot", "L_ToeBase", "L_CalfTwist01",
    "L_CalfTwist02", "L_KneeShareBone", "L_ThighTwist01", "L_ThighTwist02", "R_Thigh", "R_Calf",
    "R_KneeShareBone", "R_Foot", "R_ToeBase", "R_CalfTwist01", "R_CalfTwist02", "R_ThighTwist01",
    "R_ThighTwist02", "Waist", "Spine01", "Spine02", "NeckTwist01", "NeckTwist02", "Head", "FacialBone",
    "R_Eye", "L_Eye", "L_Clavicle", "L_Upperarm", "L_Forearm", "L_ForearmTwist01", "L_ForearmTwist02",
    "L_ElbowShareBone", "L_Hand", "L_Pinky1", "L_Pinky2", "L_Pinky3", "L_Ring1", "L_Ring2", "L_Ring3",
    "L_Mid1", "L_Mid2", "L_Mid3", "L_Index1", "L_Index2", "L_Index3", "L_Thumb1", "L_Thumb2", "L_Thumb3",
    "L_UpperarmTwist01", "L_UpperarmTwist02", "R_Clavicle", "R_Upperarm", "R_Forearm", "R_ElbowShareBone",
    "R_ForearmTwist01", "R_ForearmTwist02", "R_Hand", "R_Ring1", "R_Ring2", "R_Ring3", "R_Mid1", "R_Mid2",
    "R_Mid3", "R_Thumb1", "R_Thumb2", "R_Thumb3", "R_Index1", "R_Index2", "R_Index3", "R_Pinky1",
    "R_Pinky2", "R_Pinky3", "R_UpperarmTwist01", "R_UpperarmTwist02"]

# Booca's 66 bones. The 14 helper bones (ShouH, ArmTw, ElbH, ForeTw1/2, HipH,
# KneeH on each side) have no counterpart on the Commons rig.
HELPERS = ['ShouH', 'ArmTw', 'ElbH', 'ForeTw1', 'ForeTw2', 'HipH', 'KneeH']
DIGITS = [('Index', 'Index'), ('Middle', 'Mid'), ('Ring', 'Ring'), ('Pinky', 'Pinky'), ('Thumb', 'Thumb')]


def bone_map():
    m = {'m_Hips': 'Hip', 'm_Spine': 'Waist', 'm_Spine1': 'Spine01', 'm_Spine2': 'Spine02',
         'm_Neck': 'NeckTwist01', 'm_Head': 'Head'}
    for s, side in (('Left', 'L'), ('Right', 'R')):
        m[f'm_{s}Shoulder'] = f'{side}_Clavicle'
        m[f'm_{s}Arm'] = f'{side}_Upperarm'
        m[f'm_{s}ForeArm'] = f'{side}_Forearm'
        m[f'm_{s}Hand'] = f'{side}_Hand'
        m[f'm_{s}UpLeg'] = f'{side}_Thigh'
        m[f'm_{s}Leg'] = f'{side}_Calf'
        m[f'm_{s}Foot'] = f'{side}_Foot'
        m[f'm_{s}ToeBase'] = f'{side}_ToeBase'
        for src, tgt in DIGITS:
            for n in (1, 2, 3):
                m[f'm_{s}Hand{src}{n}'] = f'{side}_{tgt}{n}'
    return m


def glb_bones(path):
    b = Path(path).read_bytes()
    clen, _ = struct.unpack('<II', b[12:20])
    j = json.loads(b[20:20 + clen])
    nodes = j['nodes']
    return [nodes[i].get('name') for i in j['skins'][0]['joints']]


def fnv(s):
    """The hash app/js/sprache.js uses to look a German text up in a/en.json."""
    h, g = 0x811c9dc5, 0x1000193
    for ch in s:
        c = ord(ch)
        h = ((h ^ c) * 16777619) & 0xffffffff
        g = ((g ^ c) * 2246822519) & 0xffffffff
    b36 = lambda n: '' if n == 0 else b36(n // 36) + '0123456789abcdefghijklmnopqrstuvwxyz'[n % 36]
    return b36(h) + b36(g)


def stufe(x):
    """The trust label rule of app/js/stand.js: 3 Verified, 2 Partly backed, 1 Calculated."""
    if not x.get('berechnet') and x.get('gemessen') and not x.get('reparatur') and not x.get('ungeprueft'):
        return 3
    if not x.get('berechnet') and not x.get('reparatur') and not x.get('ungeprueft') and (
            x.get('mittel') or x.get('teilweise') or x.get('gemessen')):
        return 2
    return 1


def main():
    (OUT / 'data' / 'clips').mkdir(parents=True, exist_ok=True)
    (OUT / 'booca').mkdir(parents=True, exist_ok=True)

    daten = {x['key']: x for x in json.loads((SRC / 'app/a/daten.json').read_text())}
    en = json.loads((SRC / 'app/a/en.json').read_text())
    tr = lambda s, sport='': en.get(fnv(sport + '|' + s)) or en.get(fnv(s)) or s

    motions = []
    for key in MOTIONS:
        x = daten[key]
        clip = SRC / 'app/a/clips' / f'{key}.bin'
        b = clip.read_bytes()
        hl = struct.unpack('<I', b[:4])[0]
        h = json.loads(b[4:4 + hl])
        if h.get('ding'):
            raise SystemExit(f'{key} has equipment; pick a motion without it')
        shutil.copyfile(clip, OUT / 'data' / 'clips' / f'{key}.bin')
        label = LABELS[stufe(x)]
        motions.append({
            'key': key, 'sport': tr(x['sport']), 'name': tr(x['bewegung'], x['sport']),
            'nameDe': x['bewegung'], 'sportDe': x['sport'], 'label': label,
            'source': x.get('art'), 'recording': x.get('nr'),
            'frames': h['n'], 'fps': h['fps'], 'seconds': round(h['n'] / h['fps'], 3),
            'cyclic': bool(h.get('kreis')), 'phases': [p[0] for p in h.get('phasen', [])],
            'file': f'data/clips/{key}.bin',
        })
    (OUT / 'data' / 'motions.json').write_text(json.dumps({
        'source': 'https://github.com/marcohildebrandmh-ops/booca-all-sports',
        'credit': 'Motions and muscle data: Booca All Sports, booca.org, CC BY 4.0',
        'totals': {'motions': 1928, 'sports': 414, 'Verified': 90, 'Partly backed': 487, 'Calculated': 1351},
        'motions': motions,
    }, indent=1, ensure_ascii=False) + '\n')

    # figure, colour texture and licences
    shutil.copyfile(SRC / 'app/a/muskel/muskel.glb', OUT / 'booca/muskel.glb')
    shutil.copyfile(SRC / 'app/a/muskel/muskel_c.webp', OUT / 'booca/muskel_c.webp')
    for name in ('LICENSE', 'LICENSE-DATA', 'NOTICE'):
        shutil.copyfile(SRC / name, OUT / 'booca' / name)

    src_bones = glb_bones(OUT / 'booca/muskel.glb')
    m = bone_map()
    missing_src = [b for b in src_bones if b not in m]
    missing_tgt = [b for b in m.values() if b not in TARGET_BONES]
    if missing_tgt:
        raise SystemExit(f'map names not on the Commons rig: {missing_tgt}')
    if sorted(missing_src) != sorted([f'm_{s}{h}' for s in ('Left', 'Right') for h in HELPERS]):
        raise SystemExit(f'unexpected unmapped source bones: {missing_src}')
    doc = {
        'sourceRig': {'figure': 'booca/muskel.glb', 'bones': len(src_bones), 'rest': 'T-pose, all rest rotations identity'},
        'targetRig': {'figure': '/live/sect-courts/foundry/characters/*.glb', 'bones': len(TARGET_BONES),
                      'rest': 'A-pose, rest rotations read from each GLB'},
        'map': m,
        'sourceUnmapped': missing_src,
        'targetUnmapped': [b for b in TARGET_BONES if b not in set(m.values())],
        'hips': {'source': 'm_Hips', 'target': 'Hip'},
    }
    (OUT / 'bone-map.json').write_text(json.dumps(doc, indent=1) + '\n')
    print(f'{len(motions)} motions, {len(m)} mapped bones, {len(doc["targetUnmapped"])} target bones at rest')
    for mm in motions:
        print(f"  {mm['label']:13s} {mm['sport']:10s} {mm['name']} ({mm['seconds']}s)")


if __name__ == '__main__':
    main()
