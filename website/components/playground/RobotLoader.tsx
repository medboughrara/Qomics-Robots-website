"use client";

import { useEffect, useRef, useState, Suspense } from "react";
import { SortingCell } from "@/lib/sortingCell";
import SortingCellPanel from "./sortingCell/SortingCellPanel";
import GlassButton from "./controlButtons/GlassButton";
import { RiRobot2Line } from "@remixicon/react";
import { isTypingInField } from "@/lib/utils";
import { robotConfigMap } from "@/config/robotConfig";
import * as THREE from "three";
import { Html, useProgress } from "@react-three/drei";
import { ControlPanel } from "./keyboardControl/KeyboardControl";
import { useRobotControl } from "@/hooks/useRobotControl";
import { Canvas } from "@react-three/fiber";
import { ChatControl } from "./chatControl/ChatControl";
import LeaderControl from "../playground/leaderControl/LeaderControl";
import { useLeaderRobotControl } from "@/hooks/useLeaderRobotControl";
import { RobotScene } from "./RobotScene";
import KeyboardControlButton from "../playground/controlButtons/KeyboardControlButton";
import ChatControlButton from "../playground/controlButtons/ChatControlButton";
import LeaderControlButton from "../playground/controlButtons/LeaderControlButton";
import RecordButton from "./controlButtons/RecordButton";
import RecordControl from "./recordControl/RecordControl";
import {
  getPanelStateFromLocalStorage,
  setPanelStateToLocalStorage,
} from "@/lib/panelSettings";

export type JointDetails = {
  name: string;
  servoId: number;
  limit: {
    lower?: number;
    upper?: number;
  };
  jointType: "revolute" | "continuous";
};

type RobotLoaderProps = {
  robotName: string;
};

function Loader() {
  const { progress } = useProgress();
  return (
    <Html center className="text-4xl text-white">
      {progress} % loaded
    </Html>
  );
}

export default function RobotLoader({ robotName }: RobotLoaderProps) {
  const [jointDetails, setJointDetails] = useState<JointDetails[]>([]);
  const [showControlPanel, setShowControlPanel] = useState(() => {
    const stored = getPanelStateFromLocalStorage("keyboardControl", robotName);
    return stored !== null ? stored : (typeof window !== "undefined" && window.innerWidth >= 900);
  });
  const [showLeaderControl, setShowLeaderControl] = useState(() => {
    return getPanelStateFromLocalStorage("leaderControl", robotName) ?? false;
  });
  const [showChatControl, setShowChatControl] = useState(() => {
    return getPanelStateFromLocalStorage("chatControl", robotName) ?? false;
  });
  const [showRecordControl, setShowRecordControl] = useState(() => {
    return getPanelStateFromLocalStorage("recordControl", robotName) ?? false;
  });
  const config = robotConfigMap[robotName];
  // colour-sorting cell (parts stream, RGB sensor, boxes, manual / scripted control), for configs that have one
  const [cell] = useState(() => (config?.sortingCell ? new SortingCell() : null));
  const [showCellPanel, setShowCellPanel] = useState(true);

  // Get leader robot servo IDs (exclude continuous joint types)
  const leaderServoIds = jointDetails
    .filter((j) => j.jointType !== "continuous")
    .map((j) => j.servoId);

  // Initialize leader robot control hook
  const leaderControl = useLeaderRobotControl(leaderServoIds);

  if (!config) {
    throw new Error(`Robot configuration for "${robotName}" not found.`);
  }

  const {
    urdfUrl,
    orbitTarget,
    camera,
    keyboardControlMap,
    compoundMovements,
    systemPrompt,
    urdfInitJointAngles,
  } = config;

  const {
    isConnected,
    connectRobot,
    disconnectRobot,
    jointStates,
    updateJointSpeed,
    setJointDetails: updateJointDetails,
    updateJointDegrees,
    updateJointsDegrees,
    updateJointsSpeed,
    isRecording,
    recordData,
    startRecording,
    stopRecording,
    clearRecordData,
    syncFromRobot,
  } = useRobotControl(jointDetails, urdfInitJointAngles);

  useEffect(() => {
    updateJointDetails(jointDetails);
  }, [jointDetails, updateJointDetails]);

  // when the sorting cell's auto mode stops, the manual controls continue from where the arm is
  const updateJointsDegreesRef = useRef(updateJointsDegrees);
  updateJointsDegreesRef.current = updateJointsDegrees;
  useEffect(() => {
    if (!cell) return;
    cell.onAutoStop = (angles) => {
      const ids = config.jointNameIdMap ?? {};
      updateJointsDegreesRef.current(
        Object.entries(angles)
          .filter(([name]) => ids[name] !== undefined)
          .map(([name, rad]) => ({ servoId: ids[name], value: (rad * 180) / Math.PI }))
      );
    };
  }, [cell, config]);

  // a manual command (keyboard, chat, buttons) while the cell runs its script takes over: switch to Manual, then
  // replay the key once the arm pose has been handed back to the UI state (else it would move from a stale pose)
  useEffect(() => {
    if (!cell) return;
    const controlKeys = new Set([
      ...Object.values(config.keyboardControlMap ?? {}).flat(),
      ...(config.compoundMovements ?? []).flatMap((cm) => cm.keys),
    ]);
    const released = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingInField(e) || cell.mode !== "auto" || !controlKeys.has(e.key)) return;
      e.stopImmediatePropagation();
      cell.setMode("manual");
      released.delete(e.key);
      setTimeout(() => {
        if (!released.has(e.key)) window.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, bubbles: true }));
      }, 50);
    };
    const onKeyUp = (e: KeyboardEvent) => released.add(e.key);
    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("keyup", onKeyUp, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("keyup", onKeyUp, { capture: true });
    };
  }, [cell, config]);

  // sorting cell belt: same keys as the conveyor pages (c run, x stop, +/- speed, hold arrows to jog);
  // the chat / voice commands press these keys too
  useEffect(() => {
    if (!cell) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingInField(e)) return;
      if (e.key === "c") cell.beltRun();
      else if (e.key === "x") cell.beltStop();
      else if (e.key === "+" || e.key === "=") cell.beltFaster(0.005);
      else if (e.key === "-" || e.key === "_") cell.beltFaster(-0.005);
      else if (e.key === "ArrowRight") cell.beltJog(1);
      else if (e.key === "ArrowLeft") cell.beltJog(-1);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if ((e.key === "ArrowRight" && cell.jog === 1) || (e.key === "ArrowLeft" && cell.jog === -1)) cell.beltJog(0);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [cell]);

  // Functions to handle panel state changes and localStorage updates
  const toggleControlPanel = () => {
    setShowControlPanel((prev) => {
      const newState = !prev;
      setPanelStateToLocalStorage("keyboardControl", newState, robotName);
      return newState;
    });
  };

  const toggleLeaderControl = () => {
    setShowLeaderControl((prev) => {
      const newState = !prev;
      setPanelStateToLocalStorage("leaderControl", newState, robotName);
      return newState;
    });
  };

  const toggleChatControl = () => {
    setShowChatControl((prev) => {
      const newState = !prev;
      setPanelStateToLocalStorage("chatControl", newState, robotName);
      return newState;
    });
  };

  const toggleRecordControl = () => {
    setShowRecordControl((prev) => {
      const newState = !prev;
      setPanelStateToLocalStorage("recordControl", newState, robotName);
      return newState;
    });
  };

  const hideControlPanel = () => {
    setShowControlPanel(false);
    setPanelStateToLocalStorage("keyboardControl", false, robotName);
  };

  const hideLeaderControl = () => {
    setShowLeaderControl(false);
    setPanelStateToLocalStorage("leaderControl", false, robotName);
  };

  const hideChatControl = () => {
    setShowChatControl(false);
    setPanelStateToLocalStorage("chatControl", false, robotName);
  };

  const hideRecordControl = () => {
    setShowRecordControl(false);
    setPanelStateToLocalStorage("recordControl", false, robotName);
  };

  return (
    <>
      <Canvas
        shadows
        camera={{
          position: camera.position,
          fov: camera.fov,
        }}
        onCreated={({ scene }) => {
          scene.background = new THREE.Color(0x263238);
        }}
      >
        <Suspense fallback={<Loader />}>
          <RobotScene
            robotName={robotName}
            urdfUrl={urdfUrl}
            orbitTarget={orbitTarget}
            setJointDetails={setJointDetails}
            jointStates={jointStates}
            cell={cell}
          />
        </Suspense>
      </Canvas>

      <ControlPanel
        show={showControlPanel}
        onHide={hideControlPanel}
        updateJointsSpeed={updateJointsSpeed}
        jointStates={jointStates}
        updateJointDegrees={updateJointDegrees}
        updateJointsDegrees={updateJointsDegrees}
        updateJointSpeed={updateJointSpeed}
        isConnected={isConnected}
        connectRobot={connectRobot}
        disconnectRobot={disconnectRobot}
        keyboardControlMap={keyboardControlMap}
        compoundMovements={compoundMovements}
        syncFromRobot={syncFromRobot}
      />
      <ChatControl
        show={showChatControl}
        onHide={hideChatControl}
        robotName={robotName}
        systemPrompt={systemPrompt}
      />
      {/* LeaderControl overlay */}
      <LeaderControl
        show={showLeaderControl}
        onHide={hideLeaderControl}
        leaderControl={leaderControl}
        jointDetails={jointDetails}
        onSync={(leaderAngles: { servoId: number; angle: number }[]) => {
          const revoluteJoints = jointDetails.filter(
            (j) => j.jointType === "revolute"
          );
          const revoluteServoIds = new Set(
            revoluteJoints.map((j) => j.servoId)
          );
          updateJointsDegrees(
            leaderAngles
              .filter((la) => revoluteServoIds.has(la.servoId))
              .map(
                ({ servoId, angle }: { servoId: number; angle: number }) => ({
                  servoId,
                  value: angle,
                })
              )
          );
        }}
      />

      {/* Record Control overlay */}
      <RecordControl
        show={showRecordControl}
        onHide={hideRecordControl}
        isRecording={isRecording}
        recordData={recordData}
        startRecording={startRecording}
        stopRecording={stopRecording}
        clearRecordData={clearRecordData}
        updateJointsDegrees={updateJointsDegrees}
        updateJointsSpeed={updateJointsSpeed}
        jointDetails={jointDetails}
        leaderControl={{
          isConnected: leaderControl.isConnected,
          disconnectLeader: leaderControl.disconnectLeader,
        }}
      />

      {cell && (
        <SortingCellPanel cell={cell} show={showCellPanel} onHide={() => setShowCellPanel(false)} />
      )}

      <div className="absolute bottom-5 left-0 right-0">
        <div className="flex justify-center items-center">
          <div className="flex gap-2 max-w-md">
            {cell && (
              <GlassButton
                onClick={() => setShowCellPanel((v) => !v)}
                icon={<RiRobot2Line size={24} />}
                tooltip="Sorting cell"
                pressed={showCellPanel}
              />
            )}
            <LeaderControlButton
              showControlPanel={showLeaderControl}
              onToggleControlPanel={toggleLeaderControl}
            />
            <KeyboardControlButton
              showControlPanel={showControlPanel}
              onToggleControlPanel={toggleControlPanel}
            />
            <ChatControlButton
              showControlPanel={showChatControl}
              onToggleControlPanel={toggleChatControl}
            />
            <RecordButton
              showControlPanel={showRecordControl}
              onToggleControlPanel={toggleRecordControl}
            />
          </div>
        </div>
      </div>
    </>
  );
}
