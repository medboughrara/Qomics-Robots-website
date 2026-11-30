# Lab-Volt 5150 robot arm: 3D parts and URDF

Reconstructed model of the Lab-Volt 5150 5-axis arm with gripper. Lab-Volt publishes no CAD for this arm:
the model is sized to the datasheet (reach 432 mm, joint ranges 338 / 181 / 198 / 185 / 360°); every other
dimension, and the whole internal drivetrain, is an estimate. Units: millimetres in CAD, metres in the URDF.
Zero pose: arm vertical, +Z up.

## Contents

| Folder / file | Content |
|---|---|
| `step/` | 38 parts (STEP), design orientation, origin = part frame |
| `stl/` | the same parts as STL |
| `assembly/` | full assemblies (STEP): zero pose and horizontal reach, with and without the drivetrain |
| `solidworks/labvolt5150_arm_belts_v2.SLDASM` + `parts/` | SolidWorks 2025 simulation-ready assembly: joint and limit mates (1 DOF per joint, fully constrained), multi-stage GT2 belt drive with transfer pulleys (11 fixed-length belts) |
| `urdf/labvolt5150_arm_sim.urdf` + `meshes/` | URDF (8 links, 7 joints: J1–J5 revolute, J6a/J6b prismatic fingers), visual meshes per link and per-part collision meshes; renders `render_*.png` |
| `docs/Arm_Drivetrain_Drawings.pdf` | drivetrain drawings |
| `mates_verification.csv` | mates measured on the solids |
| `manifest.csv`, `gear_data.csv` | part list, gear data |

## Joints (URDF)

| Joint | Axis | Limit |
|---|---|---|
| J1_waist | Z | ±169° |
| J2_shoulder | Y | ±90.5° |
| J3_elbow | Y | ±99° |
| J4_wrist_pitch | Y | ±92.5° |
| J5_wrist_roll | Z | ±180° |
| J6a / J6b fingers | ±Y | 0 … 12.5 mm |

Link lengths: shoulder axis 169 mm above the floor, upper arm 152 mm, forearm 152 mm, wrist 40 mm,
fingertip 88 mm beyond the wrist-pitch axis.

## Belt drive

Every belt runs between pulleys on the same link or on a joint axis carried by that link, so its centre distance
is constant at every pose (verified: max change 0.0004 mm over 21 poses, no interferences). Motors stay on the
waist. Reduction motor → joint: J2 3.0 (60:20 gear), elbow 2.667, wrist pitch 2.667, wrist roll 2.0,
gripper 3.556; the elbow and wrist chains are coupled to the shoulder / elbow angles through the transfer pulleys.

## On the website

The web version (coloured meshes, gripper as a revolute cable pulley with `<mimic>` fingers) is in
`website/public/URDFs/labvolt5150/`, used by the pages `labvolt-5150-conveyor` (arm beside the conveyor) and
`labvolt-5150-sorting` (colour-sorting cell with manual / automatic control).

## Not verified

Real 5150 dimensions, motor torques and speeds; belt tension and commercial belt lengths; the arm is driven on the
real robot by the Lab-Volt controller (RoboCIM), which needs its own bridge before the website can command it.
