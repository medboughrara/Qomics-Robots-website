import React, { useEffect, useRef, useState } from "react";
import {
  JointState,
  UpdateJointSpeed,
  UpdateJointsSpeed,
} from "../../../hooks/useRobotControl";
import { DirectionalButton } from "./DirectionalButton";
import { isTypingInField } from "../../../lib/utils";

// conveyor drive roller: speed 1000 -> 2 rad/s (RobotScene: angle += speed * dt / 500) x 20.75 mm pitch radius
const CONVEYOR_MM_S_AT_MAX = 41.5;

type ContinuousJointsTableProps = {
  joints: JointState[];
  updateJointSpeed: UpdateJointSpeed;
  updateJointsSpeed: UpdateJointsSpeed; // Add updateJointsSpeed prop
  maxSpeed: number;
};

const formatSpeed = (speed?: number | "N/A" | "error") => {
  if (speed === "error") {
    return <span className="text-red-500">Error</span>;
  }
  if (typeof speed === "number") {
    return speed.toFixed(0);
  }
  return "/";
};

export function ContinuousJointsTable({
  joints,
  updateJointSpeed,
  updateJointsSpeed,
}: ContinuousJointsTableProps) {
  const maxSpeed = 1000; // Define max speed for the robot
  const [keyState, setKeyState] = useState<string | null>(null); // Track current key state
  const isWheelBase = joints.length >= 3; // 3-wheel base uses all arrows; a conveyor only Left/Right
  // conveyor: runs continuously ("c") or only while jogged (hold arrows); "x" stops, "+" / "-" change the speed
  const [running, setRunning] = useState(false);
  const [factor, setFactor] = useState(1);
  const runningRef = useRef(false);
  const factorRef = useRef(1);
  const setAll = (speed: number) =>
    updateJointsSpeed(joints.map((joint) => ({ servoId: joint.servoId!, speed })));
  const beltRun = () => {
    runningRef.current = true;
    setRunning(true);
    setAll(-maxSpeed * factorRef.current); // forward = the ArrowRight direction
  };
  const beltStop = () => {
    runningRef.current = false;
    setRunning(false);
    setAll(0);
  };
  const changeSpeed = (delta: number) => {
    factorRef.current = Math.min(1.5, Math.max(0.25, factorRef.current + delta));
    setFactor(factorRef.current);
    if (runningRef.current) setAll(-maxSpeed * factorRef.current);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (isTypingInField(event)) return; // typing in the chat box must not drive the wheels / belt
    // Up/Down drive a 3-wheel base; a conveyor (single drive joint) only uses Left/Right
    if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !isWheelBase) return;
    if (!isWheelBase) {
      if (event.key === "c") return beltRun();
      if (event.key === "x") return beltStop();
      if (event.key === "+" || event.key === "=") return changeSpeed(0.125);
      if (event.key === "-" || event.key === "_") return changeSpeed(-0.125);
    }
    const f = isWheelBase ? 1 : factorRef.current;
    switch (event.key) {
      case "ArrowUp":
        setKeyState("forward");
        updateJointsSpeed([
          { servoId: joints[0].servoId!, speed: -maxSpeed },
          { servoId: joints[2].servoId!, speed: maxSpeed },
        ]);
        break;
      case "ArrowDown":
        setKeyState("backward");
        updateJointsSpeed([
          { servoId: joints[0].servoId!, speed: maxSpeed },
          { servoId: joints[2].servoId!, speed: -maxSpeed },
        ]);
        break;
      case "ArrowLeft":
        setKeyState("left");
        updateJointsSpeed(
          joints.map((joint) => ({ servoId: joint.servoId!, speed: maxSpeed * f }))
        );
        break;
      case "ArrowRight":
        setKeyState("right");
        updateJointsSpeed(
          joints.map((joint) => ({ servoId: joint.servoId!, speed: -maxSpeed * f }))
        );
        break;
      default:
        break;
    }
  };

  const handleKeyUp = (event?: KeyboardEvent) => {
    // only arrow keys drive the wheels/belt: releasing an arm key must not stop them
    if (event?.key && !event.key.startsWith("Arrow")) return;
    setKeyState(null);
    // a conveyor running continuously goes back to its running speed after a jog
    setAll(!isWheelBase && runningRef.current ? -maxSpeed * factorRef.current : 0);
  };

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [joints, maxSpeed]);

  return (
    <div className={"mt-4 flex relative " + (isWheelBase ? "" : "min-h-[6.5rem]")}>
      {/* Wheel Status Table */}
      <div className="flex-1">
        <table className="table-auto w-full text-left text-sm">
          <thead>
            <tr>
              <th className="border-b border-gray-600 pb-1 pr-2">Wheel</th>
              <th className="border-b border-gray-600 pb-1 text-center px-2">
                Speed
              </th>
              <th className="px-8 border-b border-gray-600">Control</th>
            </tr>
          </thead>
          <tbody>
            {joints.map((detail) => (
              <tr key={detail.servoId}>
                <td className="py-1">{detail.name}</td>
                <td className="py-1 pr-2 text-center">
                  {formatSpeed(detail.speed)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Directional Control Section */}
      <div className="absolute right-3 top-10">
        <div className="flex flex-col items-center gap-1">
          {isWheelBase && (
            <DirectionalButton
              direction="up"
              onMouseDown={() =>
                handleKeyDown({ key: "ArrowUp" } as KeyboardEvent)
              }
              onMouseUp={handleKeyUp}
              isActive={keyState === "forward"}
            />
          )}
          <div className="flex gap-1">
            <DirectionalButton
              direction="left"
              onMouseDown={() =>
                handleKeyDown({ key: "ArrowLeft" } as KeyboardEvent)
              }
              onMouseUp={handleKeyUp}
              isActive={keyState === "left"}
            />
            {isWheelBase && (
              <DirectionalButton
                direction="down"
                onMouseDown={() =>
                  handleKeyDown({ key: "ArrowDown" } as KeyboardEvent)
                }
                onMouseUp={handleKeyUp}
                isActive={keyState === "backward"}
              />
            )}
            <DirectionalButton
              direction="right"
              onMouseDown={() =>
                handleKeyDown({ key: "ArrowRight" } as KeyboardEvent)
              }
              onMouseUp={handleKeyUp}
              isActive={keyState === "right"}
            />
          </div>
        </div>
      </div>
      {!isWheelBase && (
        <div className="absolute left-0 bottom-0 flex items-center gap-1 text-xs">
          <button
            className={`px-2 py-0.5 rounded ${running ? "bg-green-700" : "bg-zinc-700 hover:bg-zinc-600"}`}
            onClick={beltRun}
            title='Run the belt continuously (key "c")'
          >
            Run
          </button>
          <button
            className="px-2 py-0.5 rounded bg-zinc-700 hover:bg-zinc-600"
            onClick={beltStop}
            title='Stop the belt (key "x"); hold the arrows to jog it'
          >
            Stop
          </button>
          <button className="px-1.5 rounded bg-zinc-700 hover:bg-zinc-600" onClick={() => changeSpeed(-0.125)} title='Slower (key "-")'>
            −
          </button>
          <span className="font-mono">{Math.round(CONVEYOR_MM_S_AT_MAX * factor)} mm/s</span>
          <button className="px-1.5 rounded bg-zinc-700 hover:bg-zinc-600" onClick={() => changeSpeed(0.125)} title='Faster (key "+")'>
            +
          </button>
        </div>
      )}
    </div>
  );
}
