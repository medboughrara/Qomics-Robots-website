<p align="center">
  <img width="1130" alt="Qomics-Robots home page" src="docs/images/home.jpg" />
</p>

# Qomics-Robots

Play with open-source, low-cost AI robots 🤖 — in the browser, by keyboard, chat or voice, and on real hardware.

Qomics-Robots makes it easy to simulate, control, and build your own robots. It integrates a 3D simulation
environment, an AI-powered control interface with speech, direct WebUSB communication with Feetech servos, and
industrial-style scenes: a belt conveyor and a **Lab-Volt 5150** arm with a colour-sorting cell.

Based on [Bambot](https://github.com/timqian/bambot) by Tim Qian.

---

## 🌟 Key Features

- **3D Robot Playground**: interactive simulation with Three.js / React Three Fiber and `urdf-loader` to visualize and test robot movements in the browser.
- **AI-Powered Controls & Speech**: control the robot in natural language through the chat panel (OpenAI-compatible endpoints, e.g. NVIDIA Nemotron or local **Ollama**), with in-browser voice input and **Kokoro-82M** text-to-speech synchronized with the movements.
- **WebUSB Direct Control (`feetech.js`)**: connect Chrome / Edge directly to Feetech servos (STS / SCS series) without drivers.
- **Conveyor scenes**: a 3D-printed belt conveyor that runs continuously or is jogged, alone or next to an arm.
- **Lab-Volt 5150 sorting cell**: red, green and blue parts arrive on a moving belt, an RGB sensor reads each one and the arm sorts it into the box of its colour — manually or with the built-in script.
- **Low-cost hardware**: the SO-100 arm and LeKiwi omni-directional base (~ $300), plus the full Lab-Volt 5150 CAD and URDF.

---

## 🤖 Robots

<p align="center">
  <img width="900" alt="Robots on the home page" src="docs/images/home-robots.jpg" />
</p>

| Page (`/play/<name>`) | What it is |
|---|---|
| `so-arm100` | SO-ARM100 / SO-101 arm (Feetech servos) |
| `conveyor` | 3D-printed belt conveyor with packages |
| `so-arm100-conveyor` | SO-ARM100 next to the conveyor |
| `labvolt-5150-conveyor` | Lab-Volt 5150 5-axis arm next to the conveyor |
| `labvolt-5150-sorting` | Lab-Volt 5150 colour-sorting cell (manual / auto) |

---

## 🏭 Lab-Volt 5150 sorting cell

<p align="center">
  <img width="900" alt="Lab-Volt 5150 sorting cell in auto mode" src="docs/images/labvolt-sorting-auto.jpg" />
</p>

Open `/play/labvolt-5150-sorting` and use the **Sorting cell** panel:

- **Start / Pause / Reset** the conveyor and the stream of parts (a new part every 5–6.5 s, spaced so the arm can finish one before the next arrives).
- **Manual**: drive the arm with the keyboard panel; close the gripper (`y`) on a part to grab it and open it (`6`) over the box of its colour.
- **Auto (script)**: waits for a part the RGB sensor has read, catches it on the moving belt, drops it into its box, returns and repeats. Pressing any arm key takes over in Manual.
- Live counters (spawned, sorted per colour, wrong box, lost, success rate), the last RGB reading and the current step of the script.

The cell runs in the browser as a kinematic simulation (`website/lib/sortingCell.ts`), a port of the Isaac Lab
task used for reinforcement-learning training. Auto mode only moves the simulation.

### Lab-Volt keys

| Key | Action |
|---|---|
| `1` / `q` | waist left / right |
| `2` / `w`, `3` / `e` | shoulder, elbow |
| `4` / `r`, `5` / `t` | wrist pitch, wrist roll |
| `6` / `y` | open / close the gripper |
| `8` / `i` | gripper straight **up / down** (shoulder, elbow and wrist together) |
| `o` / `u` | gripper straight **forward / back** |

### Conveyor keys (all conveyor pages)

| Key | Action |
|---|---|
| `c` | run continuously |
| `x` | stop |
| hold `→` / `←` | jog forward / backward (a running belt resumes after the jog) |
| `+` / `-` | faster / slower |

<p align="center">
  <img width="440" alt="Lab-Volt 5150 next to the conveyor" src="docs/images/labvolt-conveyor.jpg" />
  <img width="440" alt="Chat commands on the sorting cell" src="docs/images/labvolt-sorting-chat.jpg" />
</p>

---

## 📂 Project Structure

This repository is a monorepo:

- **[`website/`](website)**: Next.js application with the 3D playground, keyboard / chat / voice control, the conveyor scenes, the sorting cell and the robot assembly steps.
  - robot list and settings: [`website/config/robotConfig.ts`](website/config/robotConfig.ts)
  - sorting cell: [`website/lib/sortingCell.ts`](website/lib/sortingCell.ts), [`website/components/playground/sortingCell/`](website/components/playground/sortingCell)
  - robot models: [`website/public/URDFs/`](website/public/URDFs)
- **[`feetech.js/`](feetech.js)**: lightweight WebUSB SDK for Feetech servos (e.g. STS3215).
- **[`hardware/`](hardware)**: BOM, printable models and assembly resources.
  - **[`hardware/labvolt5150/`](hardware/labvolt5150)**: Lab-Volt 5150 STEP / STL parts, assemblies, SolidWorks simulation-ready assembly with the multi-stage belt drive, and the URDF.

---

## 🚀 Getting Started

### 1. Run the Web Interface Locally

```bash
cd website
pnpm install
pnpm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 2. Using the Feetech JS SDK

```bash
cd feetech.js
npm install
```

```javascript
import { ScsServoSDK } from "feetech.js";
const scsServoSdk = new ScsServoSDK();

// Request USB device permission and connect
await scsServoSdk.connect();

// Read current servo position
const position = await scsServoSdk.readPosition(1);
console.log(`Servo 1 Position: ${position}`);
```

For more API details, see the [SDK documentation](https://deepwiki.com/timqian/bambot/5.1-sdk-overview-and-api).

---

## 🎙️ Speech & AI Control Architecture

Speech recognition, natural-language reasoning, speech synthesis and keyboard-event emulation control both
simulated and physical robots.

```mermaid
graph TD
    User([User Voice / Text]) --> STT[Speech Recognition<br/>Web Speech API]
    STT --> CommandRouter{Command Router}
    User -->|Text Input| CommandRouter

    CommandRouter -->|Heuristic Match| SimpleActions[Local Action Heuristics<br/>per-robot keys, arm or conveyor]
    CommandRouter -->|Advanced Query| LLM[LLM / Chat Model<br/>Vercel AI SDK]

    LLM -->|Tool Call| KeyPressTool[keyPress Tool]
    KeyPressTool --> ActionExecutor[Action Executor<br/>simulateKeyPress]
    SimpleActions --> ActionExecutor

    LLM -->|Text Response| TTS[TTS Engine]
    SimpleActions -->|Dynamic Response| TTS

    TTS -->|Kokoro TTS / WebSpeech| Playback[Audio Output]
    Playback -->|onReady Sync| ActionExecutor
    ActionExecutor -->|Keyboard Events| Robot[Robot Simulator & Hardware]
```

### 1. Speech Recognition (STT)
* **API**: browser-native Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`).
* **Implementation**: the mic button in the chat panel captures English (`en-US`) speech and feeds the transcript into the command router.

### 2. Command Interpretation & Action Routing
* **Local heuristic match**: regex parsing of simple commands with durations (e.g. *2 seconds*, *500 ms*):
  * **Arm**: *left, right, up, down, forward, backward, open, close*. The keys come from each robot's `chatKeys` in `robotConfig.ts` (defaults: the SO-ARM100 layout), so the same words drive every arm correctly.
  * **Conveyor**: when the sentence mentions the *conveyor* or *belt*, only conveyor commands apply — *start / run / on*, *stop / off*, *faster*, *slower*, *forward*, *back* — so "move the belt left" never turns the arm.
* **Advanced AI interpretation**: otherwise the Vercel AI SDK calls an OpenAI-compatible endpoint (NVIDIA Nemotron by default, or Ollama) with a `keyPress` tool (`key`, `duration`); each robot's system prompt lists its keys.
* Keys typed into the chat box are never sent to the robot; only the executed commands are.

### 3. Text-to-Speech (TTS)
* **Kokoro-82M TTS (primary)**: local model run client-side with `kokoro-js` (WebAssembly / ONNX Runtime Web), voice `af_heart`.
* **Web Speech Synthesis (fallback)**: `window.speechSynthesis`.
* The chat panel can mute the voice; commands then run immediately.

### 4. Action Execution & Outputs
* **Simulated keyboard interaction**: commands become `keydown` / `keyup` events on `window`, handled by the 3D playground and the WebUSB servo control.
* **Synchronized actions**: movements start when the voice starts (`onReady` / `onstart`), so the robot moves as it speaks.
* **Outputs**: chat messages, synthesized voice, and 3D animation and/or servo commands.

---

## 🛠️ Hardware & Assembly

For the 3D printed parts, electronics and assembly instructions see the **[Hardware Guide](hardware/README.md)**.

### Lab-Volt 5150

<p align="center">
  <img height="320" alt="Lab-Volt 5150 in SolidWorks with the belt drive" src="docs/images/labvolt-solidworks.jpg" />
  <img height="320" alt="Lab-Volt 5150 URDF" src="docs/images/labvolt-urdf.jpg" />
</p>

[`hardware/labvolt5150/`](hardware/labvolt5150) contains a reconstructed model of the Lab-Volt 5150 (5 axes +
gripper, reach 432 mm): 38 STEP / STL parts, full assemblies, a SolidWorks simulation-ready assembly (1 DOF per
joint, fully constrained) with a multi-stage GT2 belt drive whose 11 belts keep a constant length at every pose,
and the URDF. Lab-Volt publishes no CAD: dimensions other than the datasheet values are estimates. The real
5150 is driven by its Lab-Volt controller, which needs its own bridge before the website can command it.

---

## 📹 Demo Video (Bambot)

<a href="https://x.com/Tim_Qian/status/1901952877243122014">
  <img alt="Bambot, open source, low-cost humanoid ($300)" src="https://github.com/user-attachments/assets/bc9536e2-1fa6-4cb5-99f3-15a794bf09cf" width="600" style="height:auto;" />
</a>
