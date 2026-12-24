[English](MODEL.md)　 · 　**简体中文**　 · 　[日本語](MODEL.ja.md)

# 6.3 合成轨迹重建模型

模型在稀疏关键姿势间补出上半身轨迹，求解器处理骨架和腿部约束。共 636,118 个参数。`runtime/sparse.js` 实现推理，命令行重建使用 Node.js。示例直接播放，走跑和已保存轨迹各有独立的路径。

本版权重由 `learning/synthetic.py` 生成的合成轨迹训练，未包含第三方动作库或内部实验权重。内部实验的训练输入不同，不能直接沿用其视觉评测结论。

记录中的种子为 6413，批量 96，训练 2,400 步。训练、验证、留出集分别为 12,288、768、1,024 例。[指标](metrics.json)中位置误差单位为臂长，速度为每刻度臂长。3、5、7 个姿势是训练时的评估，不代表用户对命令行 7、13、21 的偏好。

安装 Python、NumPy、PyTorch 后，在程序目录运行 `python learning/train.py local/trained`，使用新目录。支持 CPU 或兼容 CUDA 设备，浮点结果可能有差异。请在独立副本内替换 `model/synthetic.json`，然后运行 `python build_viewer.py` 和 `python tests/smoke.py`。训练不需要人物文件。程序和公开权重适用 [MIT](../NOTICE.md)。

---

[Ajian Motion](../README.zh-CN.md)
