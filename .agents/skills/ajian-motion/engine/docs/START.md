**English**　 · 　[简体中文](START.zh-CN.md)　 · 　[日本語](START.ja.md)

# Start with Ajian

## Preview offline

1. Extract the entire full kit. Open **Start.html** in desktop Chrome or Edge with WebGL 2 enabled. The viewer starts in English. Switch to Simplified Chinese or Japanese in the upper right if you prefer. To use Ajian, read the character terms and accept them yourself if you agree.
2. Choose **Start with Ajian**. Pick 12 to see a greeting or 35 for seven wrist-led cuts. Choose Hands or Overview in 35.
3. Drag to orbit, scroll to zoom and use the slider to scrub. With focus on the stage, Space toggles playback. Comma and period step one frame. Export JSON saves motion data. Open motion loads a completed JSON track.
4. The source checkout includes a character-free `index.html`. To preview there, choose the matching `Ajian-Character/Ajian-AC02.ajian` from your own full kit. The engine and tests can run without it.

The built-in viewer also offers **Skeleton only** without accepting the character license. Choose **Ajian AC02** when you want to load the character. Your browser remembers your language and initial choice locally. Open **Character license** to review the terms or clear a saved agreement. Another browser, a different file location, blocked or cleared storage, or updated terms may require a new confirmation.

## Generate locally

Open the folder containing `motion.py`. In the full kit this is `ajian-motion/`. Use Python 3.10 or 3.11. Installing dependencies may require internet access. Pose reconstruction also requires Node.js (tested with version 24). If Node is outside PATH, set `AJIAN_NODE` to its absolute executable path. No npm install is needed.

Choose the commands for your system. They create an isolated environment. Keep using that terminal for the commands below.

### Windows PowerShell

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe motion.py --list
.\.venv\Scripts\python.exe motion.py --example run --seconds 4 --speed 3.42 --out local/run.json
```

### macOS / Linux

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python motion.py --list
.venv/bin/python motion.py --example run --seconds 4 --speed 3.42 --out local/run.json
```

Open `local/run.json` in the viewer. Existing outputs are protected. Change the name when repeating a command. Throughout the other guides, replace `python` with your environment’s Python executable as above.

**Troubleshooting** · A gray stage can mean the character is unloaded or WebGL 2 is unavailable. A JSON import needs a complete motion track, not an event file. For a new character file, use the matching full kit. For 35, retain the entire JSON so hand timing and knife data stay together.

---

[Ajian Motion](../README.md)
