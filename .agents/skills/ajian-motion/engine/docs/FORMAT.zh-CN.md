[English](FORMAT.md)　 · 　**简体中文**　 · 　[日本語](FORMAT.ja.md)

# 输入与导出

## 完整轨迹

可参考 `examples/06-wave.json`。`duration` 是秒数，`poses` 包含首尾，帧间隔相等。每行共 207 个有限数值。前三项是以米为单位的骨盆位置，随后是 51 组相对于 `rig.json` 中静止姿势的局部旋转四元数，顺序为 XYZW。+Y 向上，+Z 向前，+X 指向人物自己的右方。稀疏关节 ID 索引的是父子关系表和静止姿势表，切勿直接当作列号。四元数要归一化，相邻帧符号要连续。

可选的 `props` 按物体名称索引。每项包含 `shape`、数值 `parameter` 和 `xyz_xyzw` 样本，按片段总时长独立采样。见 `examples/raise-cup.json`。简化道具轨迹不会自动计算手指接触或表情。35 号切菜保留整个 `kitchen` 块、七次接触时间和菜刀轨迹。播放器用匹配的时长和帧数还原切菜场景。

## 关键姿势

`--input` 支持 0.1 到 30 秒的定足动作。稠密输入通过 `--keys` 选择 7、13 或 21 个姿势。重采样到 41 个时间刻度后，关键姿势至少间隔两格。21 个姿势刚好每隔两格一个。自带 `grid` 时，应有 3 至 21 个严格递增的整数，首项为 0、末项为 40，每个刻度对应一个姿势，省略 `--keys`。归一化时间为刻度除以 40。

用 `--scene` 传入[定时事件](../.agents/skills/ajian-motion/references/controls.md)。移动脚步请使用步态控制器、带步行事件的场景或完整轨迹。播放器加载程序生成后的 JSON。

## 导出

BVH 仅含 51 关节，位移单位为厘米，旋转使用 ZXY 欧拉角和度数。表情、角色和道具模型不在 BVH 中。实验性的 `--vrm` 读取用户有权使用的兼容人形模型，搭配 `--out local/target.npz` 和 0 到 1 的 `--avoidance`。NPZ 提供 frames、seconds、hips_index、parents、names 供其他工具使用。内置播放器只预览阿笺，本版没有验证其他 VRM。

## 试一段定时招呼

在程序目录中将以下内容保存为 `local/hello.json`，每次使用新的输出路径。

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

[Ajian Motion](../README.zh-CN.md)
