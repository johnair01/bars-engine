[English](FORMAT.md)　 · 　[简体中文](FORMAT.zh-CN.md)　 · 　**日本語**

# 入出力形式

## モーション全体

`examples/06-wave.json` を参照してください。`duration` は秒数、`poses` は始点と終点を含む等間隔のフレームです。1行は有限の数値207個です。先頭の3個は骨盤位置（メートル）、続く51組は `rig.json` の基準姿勢に対するローカル回転（クォータニオン、XYZW 順）です。+Y は上、+Z は前、+X は本人の右です。関節 ID は連番ではなく、親と基準姿勢の表を参照します。列番号とは異なります。クォータニオンを正規化し、隣接するフレームで符号の連続性を保ちます。

任意の `props` は物の名前をキーにし、各項目に `shape`、数値の `parameter`、`xyz_xyzw` を持ちます。全区間にわたりポーズ数とは独立にサンプリングします。例は `examples/raise-cup.json` です。小道具の軌道から指の接触や表情は自動で決まりません。35番では `kitchen` 全体、7回の接触時刻と包丁の軌道を保持します。フレーム数と長さが一致する場合に調理シーンを再生します。

## キーポーズ

`--input` には両足を固定した 0.1〜30 秒の動きを指定します。密な入力から `--keys` で 7、13、21 個を選べます。41目盛りに再サンプリングし、隣同士は2目盛り以上空けます。21個では等間隔になります。`grid` がある場合は 0 から 40 までの単調増加する整数を 3〜21 個指定し、両端を含めて各値に1ポーズずつ与えます。`--keys` は省略します。正規化時刻は目盛りの値を40で割ったものです。

`--scene` には[時間指定のイベント](../.agents/skills/ajian-motion/references/controls.md)を使います。足を動かす場合は歩行用の制御、歩行イベントを含むシーン、または完成した軌道を使ってください。ビューアには生成後の JSON を読み込みます。

## 書き出し

BVH は51関節のみで、移動量はセンチメートル、回転は ZXY 順のオイラー角（度）です。表情、モデル、小道具は含みません。実験的な `--vrm` では使用権のある対応ヒューマノイドモデルを指定し、`--out local/target.npz` と 0〜1 の `--avoidance` を使います。NPZ は外部ツール用で、frames、seconds、hips_index、parents、names を含みます。ビューアの対象は阿笺のみです。この版では他の VRM を検証していません。

## 時間指定で挨拶をつくる

以下をエンジンのディレクトリ内に `local/hello.json` として保存してください。出力先は毎回変えてください。

```json
{
  "label": "Hello",
  "seconds": 4,
  "events": [
    {
      "kind": "shift",
      "at": 0.2,
      "duration": 3.45,
      "side": "right",
      "amount": 0.025
    },
    {
      "kind": "wave",
      "side": "right",
      "at": 0.55,
      "duration": 2.9,
      "cycles": 2,
      "size": 0.64
    },
    {
      "kind": "nod",
      "at": 1.1,
      "duration": 0.86,
      "cycles": 1,
      "amount": 8
    }
  ]
}
```

```sh
python motion.py --scene local/hello.json --keys 21 --out local/hello-21.json
```

---

[Ajian Motion](../README.ja.md)
