# Bone map: Booca 66 bones → Commons Village 78 bones

Machine-readable copy: `bone-map.json` (keys `map`, `sourceUnmapped`, `targetUnmapped`, `hips`).
The code that uses it: `retarget.js`.

- **Source rig**: Booca's `muskel.glb`, 66 bones, T-pose, every rest local rotation is identity,
  faces +Z, rest hips at (0, 1.002, -0.018), rest feet at y ≈ 0.085 (foot) and 0.03 (toe).
- **Target rig**: the Commons Village Tripo rig (the `vsix-*` residents, Warrior, Wendell, Sect woman B,
  Yun), 78 bones, A-pose, rest rotations read from each GLB. `vsix-road.glb` carries one extra
  `neutral_bone` (79) that the map does not use.

52 bones are mapped. 14 Booca bones have no Commons counterpart. 26 Commons bones have no Booca
counterpart and stay at rest.

## Mapped bones (52)

| Booca bone | Commons bone | Note |
| --- | --- | --- |
| `m_Hips` | `Hip` | Root. Local rotation and the clip's root position both go here. |
| `m_Spine` | `Waist` | |
| `m_Spine1` | `Spine01` | |
| `m_Spine2` | `Spine02` | |
| `m_Neck` | `NeckTwist01` | `NeckTwist02` stays at rest, so the neck bends at its base only. |
| `m_Head` | `Head` | |
| `m_LeftShoulder` | `L_Clavicle` | |
| `m_LeftArm` | `L_Upperarm` | |
| `m_LeftForeArm` | `L_Forearm` | |
| `m_LeftHand` | `L_Hand` | |
| `m_LeftUpLeg` | `L_Thigh` | |
| `m_LeftLeg` | `L_Calf` | |
| `m_LeftFoot` | `L_Foot` | |
| `m_LeftToeBase` | `L_ToeBase` | |
| `m_LeftHandIndex1..3` | `L_Index1..3` | One to one |
| `m_LeftHandMiddle1..3` | `L_Mid1..3` | One to one |
| `m_LeftHandRing1..3` | `L_Ring1..3` | One to one |
| `m_LeftHandPinky1..3` | `L_Pinky1..3` | One to one |
| `m_LeftHandThumb1..3` | `L_Thumb1..3` | One to one |
| `m_RightShoulder` | `R_Clavicle` | |
| `m_RightArm` | `R_Upperarm` | |
| `m_RightForeArm` | `R_Forearm` | |
| `m_RightHand` | `R_Hand` | |
| `m_RightUpLeg` | `R_Thigh` | |
| `m_RightLeg` | `R_Calf` | |
| `m_RightFoot` | `R_Foot` | |
| `m_RightToeBase` | `R_ToeBase` | |
| `m_RightHandIndex1..3` | `R_Index1..3` | One to one |
| `m_RightHandMiddle1..3` | `R_Mid1..3` | One to one |
| `m_RightHandRing1..3` | `R_Ring1..3` | One to one |
| `m_RightHandPinky1..3` | `R_Pinky1..3` | One to one |
| `m_RightHandThumb1..3` | `R_Thumb1..3` | One to one |

The table lists 6 axial bones, 8 arm bones, 6 leg bones and 32 finger bones: 52.

## Booca bones with no counterpart (14), dropped

| Booca bone | What it is | Effect |
| --- | --- | --- |
| `m_LeftShouH`, `m_RightShouH` | Shoulder helper joints in the muscle mesh | None on rotation. Their share of the motion rides on the parent bone. |
| `m_LeftArmTw`, `m_RightArmTw` | Upper-arm twist helper | None on rotation. Upper-arm twist comes from `m_LeftArm` / `m_RightArm` only. |
| `m_LeftElbH`, `m_RightElbH` | Elbow helper joints | None on rotation. |
| `m_LeftForeTw1`, `m_LeftForeTw2`, `m_RightForeTw1`, `m_RightForeTw2` | Forearm twist helpers | Forearm twist is lost; the forearm follows `m_LeftForeArm` / `m_RightForeArm`. |
| `m_LeftHipH`, `m_RightHipH` | Hip helper joints | None on rotation. |
| `m_LeftKneeH`, `m_RightKneeH` | Knee helper joints | None on rotation. |

These bones exist in Booca's figure to deform its muscle mesh. They sit between two mapped bones in
the source hierarchy, and the FK of the mapped children still passes through their animated world
rotation, so the limbs still land in the right place.

## Commons bones with no Booca counterpart (26), left at rest

| Group | Commons bones | Note |
| --- | --- | --- |
| Rig root | `BoneRoot` | Never animated. |
| Pelvis | `Pelvis` | Sits between `Hip` and the thighs. Keeps its rest pose, so hip motion comes from `Hip`. |
| Neck | `NeckTwist02` | Keeps its rest pose. |
| Face | `FacialBone`, `L_Eye`, `R_Eye` | No face motion. Booca clips carry no face data. |
| Leg twist and share | `L_ThighTwist01`, `L_ThighTwist02`, `R_ThighTwist01`, `R_ThighTwist02`, `L_CalfTwist01`, `L_CalfTwist02`, `R_CalfTwist01`, `R_CalfTwist02`, `L_KneeShareBone`, `R_KneeShareBone` | Keep their rest pose. Booca's own twist helpers are dropped, so thigh and calf twist does not split across these bones. |
| Arm twist and share | `L_UpperarmTwist01`, `L_UpperarmTwist02`, `R_UpperarmTwist01`, `R_UpperarmTwist02`, `L_ForearmTwist01`, `L_ForearmTwist02`, `R_ForearmTwist01`, `R_ForearmTwist02`, `L_ElbowShareBone`, `R_ElbowShareBone` | Same as the legs. Forearm and upper-arm twist comes from the main joint bone. |

Known limit: a strongly twisted limb (a pirouette arm, a ground support hand in the cartwheel) can
show candy-wrapper thinning at the elbow or knee, because the twist bones hold their rest pose.

## Rest-pose handling

Both rigs are read once at rest, in world space, before any frame is baked.

1. **Yaw.** `yaw` is the shortest-arc quaternion that turns the source forward vector (left foot to
   left toe plus right foot to right toe, horizontal) onto the target forward vector. It puts the
   source's facing into the target's facing so a clip that turns or travels moves the target the same
   way. The characters are placed in the scene with their own facing (`yaw` 270° for the `vsix-*`
   bodies, 0° for Warrior, Wendell and Booca), so the source and the target both face the camera.
2. **Rest swing `align`.** Booca's rest is a T-pose with identity rotations; the Commons rest is an
   A-pose. Copying local angles would leave the arms in a T-pose. For each mapped bone, parents
   first: `align(bone)` is the quaternion that turns the direction from the bone to its first mapped
   child, already carried by the parent's align, onto the same direction in the source (after
   `yaw`). A leaf bone (toe tips, finger tips) takes its parent's align. `Hip` takes identity.
   This is a swing-only alignment: it does not correct roll around the bone axis.
3. **Per-frame rotation.** With `restW` the rest world rotation and `W` the animated source world
   rotation:

   ```
   delta  = yaw · (W_src · restW_src⁻¹) · yaw⁻¹      // source world change from rest, in the target frame
   W_tgt  = delta · align · restW_tgt                // target world rotation
   q_tgt  = restW_parent⁻¹ · W_tgt                    // target local rotation under the posed parent
   ```

   `W_src` is the source local quaternion chain of that frame (identity for bones missing from the
   clip's `frei` and `fest` lists).
4. **Root position.** With `sc = hipHeight_tgt / hipHeight_src` (rest hips minus the lower rest foot):

   ```
   hipW = restHip_tgt + yaw · (ro_frame − restHip_src) · sc
   ```

   in world space, then converted to the parent's local space. `ro_frame` is the Float32 root track
   of the clip. Cyclic clips carry in-place root data; travelling clips carry the real travel.
5. **Grounding.** After all frames are baked, the lowest foot point (foot and toe bones, both sides)
   across the whole clip is found. Every frame's hip height then shifts by
   `restFootY_tgt − minFoot`, so the lowest foot touches the ground at the height it has at rest.
   This removes the rig-height mismatch and keeps a jump or a kick airborne without sinking the
   support foot.
6. **Size (live tuning).** `size = 1` is the clip as authored. For other values each source local
   quaternion is slerped toward identity by `(1 − size)`, and the root offset from rest is multiplied
   by `size` before step 4. `bakeTarget` and `bakeSource` use the same rule, so both bodies show the
   same amplitude at the same Size setting. At low Size the Commons body moves toward the source
   rest pose (a T-pose); at 1.5× limbs travel beyond the authored pose.
7. **Booca figure.** `bakeSource` writes the raw clip on Booca's own bones with the same Size rule
   and the same grounding step, so the swap control compares identical tuning.

Unmapped target bones are written back to their rest rotation and position at the start of every
frame, so a previous motion cannot leave residue on them.

## Checks run

- Every one of the 12 clips was played on the Joiner in a Chromium browser; all render and animate.
- `tk_dollyo` (Verified) was compared on both bodies at the same paused clip time (t = 0.9 s of
  2.3 s, the kick extension): Booca's figure and the Commons body hold the same pose (right leg to
  head height, left arm counterbalancing).
- Forward kinematics on the raw clips (Python, no three.js) confirms the motion content: in
  `tk_dollyo` the right toe rises from 0.90 m below the hips to 0.62 m above them, and `sprint`
  alternates the toes between 0.58 m and 0.92 m below the hips.
- All 10 characters were loaded and report their bone count; none logs a missing mapped bone.
