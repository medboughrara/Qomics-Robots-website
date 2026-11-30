"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import URDFLoader, { URDFRobot, URDFJoint } from "urdf-loader";
import { OrbitControls } from "@react-three/drei";
import { GroundPlane } from "./GroundPlane";
import { robotConfigMap } from "@/config/robotConfig";
import { JointState } from "@/hooks/useRobotControl";
import { degreesToRadians } from "@/lib/utils";
import type { SortingCell } from "@/lib/sortingCell";

export type JointDetails = {
  name: string;
  servoId: number;
  limit: {
    lower?: number;
    upper?: number;
  };
  jointType: "revolute" | "continuous";
};

type RobotSceneProps = {
  robotName: string;
  urdfUrl: string;
  orbitTarget?: [number, number, number];
  setJointDetails: (details: JointDetails[]) => void;
  jointStates: JointState[];
  cell?: SortingCell | null; // colour-sorting cell (labvolt-5150-sorting)
};

export function RobotScene({
  robotName,
  urdfUrl,
  orbitTarget,
  setJointDetails,
  jointStates,
  cell,
}: RobotSceneProps) {
  const { scene } = useThree();
  const robotRef = useRef<URDFRobot | null>(null);

  useEffect(() => {
    const manager = new THREE.LoadingManager();
    const loader = new URDFLoader(manager);

    loader.load(
      urdfUrl,
      (robot) => {
        robotRef.current = robot;
        const followerNames = new Set([
          ...(robotConfigMap[robotName].followers ?? []).map((f) => f.joint),
          ...(cell?.drivenJoints ?? []),
        ]);

        const details: JointDetails[] = robot.joints
          ? Object.values(robot.joints)
              .filter(
                (
                  joint
                ): joint is URDFJoint & {
                  jointType: "revolute" | "continuous";
                } =>
                  (joint.jointType === "revolute" ||
                    joint.jointType === "continuous") &&
                  !followerNames.has(joint.name)
              )
              .map((joint) => ({
                name: joint.name,
                servoId: robotConfigMap[robotName].jointNameIdMap[joint.name],
                limit: {
                  lower:
                    joint.limit.lower === undefined
                      ? undefined
                      : Number(joint.limit.lower),
                  upper:
                    joint.limit.upper === undefined
                      ? undefined
                      : Number(joint.limit.upper),
                },
                jointType: joint.jointType,
              }))
          : [];
        setJointDetails(details);

        robot.rotateOnAxis(new THREE.Vector3(1, 0, 0), Math.PI / -2);
        robot.traverse((c) => (c.castShadow = true));
        robot.updateMatrixWorld(true);
        const scale = 15;
        robot.scale.set(scale, scale, scale);
        scene.add(robot);
        cell?.attach(robot);
      },
      undefined,
      (error) => console.error("Error loading URDF:", error)
    );
  }, [robotName, urdfUrl, setJointDetails, cell]);

  useFrame((state, delta) => {
    if (robotRef.current && robotRef.current.joints) {
      jointStates.forEach((state) => {
        const jointObj = robotRef.current!.joints[state.name];
        if (jointObj && !cell?.ownsJoint(state.name)) {
          if (
            state.degrees !== undefined &&
            typeof state.degrees === "number" &&
            jointObj.jointType !== "continuous"
          ) {
            jointObj.setJointValue(degreesToRadians(state.degrees));
          } else if (
            state.speed !== undefined &&
            typeof state.speed === "number" &&
            jointObj.jointType === "continuous"
          ) {
            const currentAngle = Number(jointObj.angle) || 0;
            jointObj.setJointValue(currentAngle + (state.speed * delta) / 500);
          }
        }
      });

      // sorting cell: belt, parts, sensor, grasping and (auto mode) the arm
      cell?.update(delta);

      // Followers (e.g. belt + packages) track their driver joint
      const joints = robotRef.current.joints;
      robotConfigMap[robotName].followers?.forEach((f) => {
        const follower = joints[f.joint];
        const driver = joints[f.driver];
        if (!follower || !driver) return;
        let value = (Number(driver.angle) || 0) * f.ratio + (f.offset ?? 0);
        if (f.wrap) {
          const [lo, hi] = f.wrap;
          const span = hi - lo;
          value = lo + ((((value - lo) % span) + span) % span);
        }
        follower.setJointValue(value);
      });
    }
  });

  return (
    <>
      <OrbitControls target={orbitTarget || [0, 0.1, 0.1]} />
      <GroundPlane />
      <directionalLight
        castShadow
        intensity={1}
        position={[2, 20, 5]}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight
        intensity={1}
        position={[-2, 20, -5]}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <ambientLight intensity={0.4} />
    </>
  );
}
