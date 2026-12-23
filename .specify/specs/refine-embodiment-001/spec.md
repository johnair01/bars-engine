# Spec: Refine Embodiment 001 (Vesper hair and collar)

Wendell's brief, 2026-11-30. Clean Up move: remove friction between a character's manufactured form and its freedom to act.

## Goal
Repair two visible defects in Vesper's rigged GLB without redesign, and leave a reusable technique for the next character.

## Requirements
1. Original `vesper.glb` stays immutable; SHA-256 `122c90f2…f1fe8` verified before and after.
2. Hair spikes removed or reduced; topknot and hair keep their sculptural form.
3. Collar keeps a recognizable layered neckline; neck and shoulder motion stays usable.
4. The two repairs are independently testable (hair only, collar only, combined).
5. Original four clips and the shared Idle and Walk still play; the refined GLB loads in the Foundry runtime.
6. Techniques name no bone or vertex; specimen settings live in a config.
7. Published through the Council MCP as `refine-embodiment-001-vesper-hair-collar`. No production change, no reward, no promotion before Wendell approves.

## Out of scope
Full robe articulation, cloth simulation, sash dynamics, other defects. Generalization claim (needs Sylva).
