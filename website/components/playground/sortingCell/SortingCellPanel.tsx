"use client";

import React, { useEffect, useState } from "react";
import { Rnd } from "react-rnd";
import { panelStyle } from "@/components/playground/panelStyle";
import { CellStats, COLOR_NAMES, SortingCell } from "@/lib/sortingCell";

const SWATCH = ["#d91a1a", "#1ab326", "#1a4de6"];
const PHASES: Record<string, string> = {
  wait: "waiting for a part the sensor has read",
  above: "moving above the part",
  descend: "descending onto the moving part",
  close: "closing the gripper",
  lift: "lifting",
  to_box: "carrying to its box",
  lower: "lowering into the box",
  open: "releasing",
  home: "returning",
};

type Props = {
  cell: SortingCell;
  show: boolean;
  onHide: () => void;
};

export default function SortingCellPanel({ cell, show, onHide }: Props) {
  const [stats, setStats] = useState<CellStats>(cell.getStats());
  const [position, setPosition] = useState({ x: 20, y: 70 });

  useEffect(() => {
    const t = setInterval(() => setStats(cell.getStats()), 200);
    return () => clearInterval(t);
  }, [cell]);

  if (!show) return null;
  const sortedTotal = stats.sorted.reduce((a, b) => a + b, 0);
  const done = sortedTotal + stats.wrong + stats.lost;
  const btn = "flex-1 px-2 py-2 rounded text-xs";

  return (
    <Rnd
      position={position}
      onDragStop={(_, d) => setPosition({ x: d.x, y: d.y })}
      bounds="window"
      className="z-50"
      enableResizing={false}
    >
      <div className={"w-72 max-h-[90vh] overflow-y-auto text-sm " + panelStyle}>
        <h3 className="mt-0 mb-3 border-b border-white/50 pb-1 font-bold text-base flex justify-between items-center">
          <span>Sorting cell</span>
          <button
            className="ml-2 text-xl hover:bg-zinc-800 px-2 rounded-full"
            title="Collapse"
            onClick={onHide}
            onTouchEnd={onHide}
          >
            ×
          </button>
        </h3>

        <div className="flex gap-2 mb-3">
          <button
            className={`${btn} ${stats.running ? "bg-yellow-600 hover:bg-yellow-500" : "bg-blue-600 hover:bg-blue-500"}`}
            onClick={() => cell.setRunning(!stats.running)}
          >
            {stats.running ? "Pause" : stats.time > 0 ? "Resume" : "Start"}
          </button>
          <button className={`${btn} bg-zinc-700 hover:bg-zinc-600`} onClick={() => cell.reset()}>
            Reset
          </button>
        </div>

        <div className="mb-3">
          <div className="mb-1 text-xs text-white/70">Control</div>
          <div className="flex rounded overflow-hidden border border-white/30">
            {(["manual", "auto"] as const).map((m) => (
              <button
                key={m}
                className={`flex-1 py-1.5 text-xs ${stats.mode === m ? "bg-white/25 font-semibold" : "hover:bg-white/10"}`}
                onClick={() => cell.setMode(m)}
              >
                {m === "manual" ? "Manual" : "Auto (script)"}
              </button>
            ))}
          </div>
          <div className="mt-1 text-xs text-white/70">
            {stats.mode === "auto"
              ? `Auto: ${PHASES[stats.phase] ?? stats.phase}`
              : "Manual: move the arm with the keyboard panel (1-5 / q-t), close the gripper (y) on a part to grab it, open it (6) over the box of its colour."}
          </div>
        </div>

        <div className="mb-3">
          <div className="mb-1 text-xs text-white/70">Conveyor</div>
          <div className="flex gap-1 mb-1">
            <button
              className={`${btn} ${stats.running && stats.beltMode === "continuous" ? "bg-green-700" : "bg-zinc-700 hover:bg-zinc-600"}`}
              onClick={() => cell.beltRun()}
              title='Run the belt continuously (key "c")'
            >
              Run
            </button>
            <button
              className={`${btn} ${stats.beltMode === "manual" ? "bg-white/25" : "bg-zinc-700 hover:bg-zinc-600"}`}
              onClick={() => cell.beltStop()}
              title='Stop the belt (key "x"); then jog it manually'
            >
              Stop
            </button>
            {([-1, 1] as const).map((d) => (
              <button
                key={d}
                className={`${btn} ${stats.jog === d ? "bg-white/30" : "bg-zinc-700 hover:bg-zinc-600"}`}
                onMouseDown={() => cell.beltJog(d)}
                onMouseUp={() => cell.beltJog(0)}
                onMouseLeave={() => stats.jog === d && cell.beltJog(0)}
                onTouchStart={() => cell.beltJog(d)}
                onTouchEnd={() => cell.beltJog(0)}
                title={d === 1 ? "Hold to jog forward (hold →)" : "Hold to jog backward (hold ←)"}
              >
                {d === 1 ? "Jog ▶" : "◀ Jog"}
              </button>
            ))}
          </div>
          <div className="flex justify-between text-xs text-white/70">
            <span>
              {stats.beltMode === "continuous" ? "continuous" : stats.jog ? "jogging" : "stopped (manual)"} · speed
            </span>
            <span className="font-mono">{Math.round(stats.beltSpeed * 1000)} mm/s</span>
          </div>
          <input
            type="range"
            min={10}
            max={60}
            step={5}
            value={Math.round(stats.beltSpeed * 1000)}
            onChange={(e) => (cell.beltSpeed = Number(e.target.value) / 1000)}
            className="w-full"
          />
          <div className="text-[11px] text-white/50">
            Keys: c run · x stop · hold ← / → jog · + / − speed. Chat / voice: “start the conveyor”, “stop the belt”,
            “conveyor faster”, “move the belt forward 3 seconds”.
          </div>
        </div>

        <div className="mb-3">
          <div className="mb-1 text-xs text-white/70">RGB sensor (last reading)</div>
          {stats.lastReading ? (
            <div className="flex items-center gap-2">
              <span
                className="inline-block w-5 h-5 rounded border border-white/40"
                style={{
                  background: `rgb(${stats.lastReading.rgb.map((v) => Math.round(v * 255)).join(",")})`,
                }}
              />
              <span className="font-mono text-xs">
                {stats.lastReading.rgb.map((v) => v.toFixed(2)).join(" ")}
              </span>
              <span className="text-xs">→ {COLOR_NAMES[stats.lastReading.color]} box</span>
            </div>
          ) : (
            <div className="text-xs text-white/50">no part read yet</div>
          )}
        </div>

        <table className="w-full text-xs">
          <tbody>
            <tr>
              <td>Time</td>
              <td className="text-right font-mono">{stats.time.toFixed(0)} s</td>
            </tr>
            <tr>
              <td>Parts spawned / on belt</td>
              <td className="text-right font-mono">
                {stats.spawned} / {stats.onBelt}
              </td>
            </tr>
            {COLOR_NAMES.map((c, k) => (
              <tr key={c}>
                <td>
                  <span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: SWATCH[k] }} />
                  sorted {c}
                </td>
                <td className="text-right font-mono">{stats.sorted[k]}</td>
              </tr>
            ))}
            <tr>
              <td>Wrong box / lost</td>
              <td className="text-right font-mono">
                {stats.wrong} / {stats.lost}
              </td>
            </tr>
            <tr>
              <td className="font-semibold">Success</td>
              <td className="text-right font-mono font-semibold">
                {done ? `${sortedTotal}/${done} (${Math.round((100 * sortedTotal) / done)}%)` : "-"}
              </td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3 text-[11px] leading-snug text-white/50">
          Simulation only: auto mode does not command a connected robot. The real Lab-Volt 5150 needs its own
          controller bridge.
        </p>
      </div>
    </Rnd>
  );
}
