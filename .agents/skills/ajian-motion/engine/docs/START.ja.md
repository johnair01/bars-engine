[English](START.md)　 · 　[简体中文](START.zh-CN.md)　 · 　**日本語**

# 初めての Ajian Motion

## オフラインで見る

1. フルキット全体を展開し、WebGL 2 に対応したパソコン版の Chrome か Edge で **Start.html** を開きます。初回は英語で表示されます。右上で日本語を選び、規約をご自身で確認してください。同意する場合のみチェックを入れます。
2. 「再生を開始」を押します。12 は振り向いて手を振る動作、35 は連続で7回切る動作です。35 では「手元」と「全体」を切り替えられます。
3. ドラッグで回転、ホイールで拡大縮小、スライダーで時間移動ができます。画面にフォーカスがあるときはスペースで再生と停止、カンマとピリオドでコマ送りができます。「JSON を保存」で動きを保存し、「モーションを開く」で完成した JSON を読み込みます。
4. ソース版の `index.html` にキャラクターは含まれません。表示するにはお手元のフルキットから `Ajian-Character/Ajian-AC02.ajian` を選択します。生成とテストはキャラクターがなくても実行できます。

内蔵ビューアで「骨格のみ表示」を選ぶと、キャラクター利用規約に同意せずに動きを確認できます。キャラクターを読み込むには「阿笺 AC02」を選択します。言語と最初の選択はブラウザに保存されます。「キャラクター利用規約」から規約を確認したり、同意の記録を消去したりできます。ブラウザやファイルの場所を変えた場合、保存が無効な場合、記録を削除した場合、規約が更新された場合は、再確認が必要になることがあります。

## 手元の環境で生成する

`motion.py` があるフォルダーを開きます。フルキットでは `ajian-motion/` です。Python 3.10 または 3.11 を使います。初回の依存パッケージのインストールにはインターネット接続が必要な場合があります。ポーズ補間には Node.js も必要です（Node 24 で確認）。PATH が通っていない場合は `AJIAN_NODE` に実行ファイルの絶対パスを指定してください。npm パッケージは不要です。

お使いの環境に合う手順で仮想環境を作成してください。その後のコマンドも同じターミナルで実行します。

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

ビューアで `local/run.json` を開きます。既存の出力は保護されるため、再実行時には別の名前を使ってください。他のガイドで `python` とある部分は、上記の仮想環境の Python に置き換えてください。

**うまくいかないとき**　画面が空白ならキャラクターの読み込みと WebGL 2 の対応状況を確認します。読み込めるのは生成後の軌道データです。イベントの JSON は先に変換してください。モデルが一致しない場合は同じ版のフルキットを使います。35 は手と包丁を同期させるため JSON 全体を残してください。

---

[Ajian Motion](../README.ja.md)
