#!/usr/bin/env python3
"""Render a foundry 3D character (public/foundry/characters/manifest.json key) into a 96x256 woka sheet (3 frames x 4 facings, 32x64 cells).
Usage: python3 scripts/wa/render-3d-sprite.py <manifest-key> <out.png>   (needs playwright + chromium; serves public/ locally; three.js comes from the CDN)"""
import base64, http.server, io, os, sys, threading, functools
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
key, out = sys.argv[1], sys.argv[2]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, p):
        p = p.split('?')[0]
        return os.path.join(ROOT, 'scripts/wa/render-3d-sprite.html') if p == '/render.html' else os.path.join(ROOT, 'public', p.lstrip('/'))
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Q); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM', '/opt/pw-browsers/chromium'), args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']); pg = b.new_page()
    pg.on('console', lambda m: print('console:', m.text) if m.type == 'error' else None)
    pg.goto(f'http://127.0.0.1:{srv.server_port}/render.html?char={key}'); pg.wait_for_function('window.__ready', timeout=120000)
    big = Image.open(io.BytesIO(base64.b64decode(pg.evaluate('window.__sheet').split(',')[1]))).convert('RGBA'); b.close()
sheet = Image.new('RGBA', (96, 256))
for r in range(4):
    for c in range(3):
        cell = big.crop((c * 128, r * 256, c * 128 + 128, r * 256 + 256)).resize((32, 64), Image.BOX)
        a = cell.getchannel('A').point(lambda v: 255 if v > 110 else 0); cell.putalpha(a); sheet.paste(cell, (c * 32, r * 64))
sheet.save(out); print('wrote', out)
