"use client"

import { useMemo, useRef, useState } from "react"
import { Html } from "@react-three/drei"
import { useFrame } from "@react-three/fiber"
import { Quaternion, Vector3 } from "three"
import type { Group } from "three"
import type { PoleDirection, SatelliteData } from "@/lib/planet-data"
import { J2000_EPOCH_UTC } from "@/lib/orbit"
import { getOrbitFrameQuaternion } from "@/lib/orbit-frame"
import { getSatelliteOrbitState } from "@/lib/planet-angle"
import { getCalculatedSatelliteState } from "@/lib/satellite-model"
import { AxialTiltIndicator, getAxisQuaternion, getLocalPoleVector, getObjectLabelOffset, type FocusTargetRef } from "./orbit"
import { EllipseOrbit } from "./ellipse-orbit"

const IDENTITY_QUATERNION = new Quaternion()

export function Satellite({
    simTimeRef,
    satellite,
    onSelect,
    isSelected,
    dimOrbit,
    orbitOpacity,
    focusTargetRef,
    parentPoleDirection,
    parentOrbitPlaneQuaternion,
    scale,
}: {
    simTimeRef: { current: Date }
    satellite: SatelliteData & { parentPlanetName: string }
    onSelect: (satellite: SatelliteData & { parentPlanetName: string }) => void
    isSelected: boolean
    dimOrbit: boolean
    orbitOpacity?: number
    focusTargetRef?: FocusTargetRef | null
    parentPoleDirection: PoleDirection
    parentOrbitPlaneQuaternion: Group["quaternion"]
    scale: {
        distance: number,
        radius: number,
    }
}) {
    const groupRef = useRef<Group>(null)
    const frameRef = useRef<Group>(null)
    const pathRef = useRef<Group>(null)
    const axisRef = useRef<Group>(null)
    const worldPositionRef = useRef(new Vector3())
    const [hovered, setHovered] = useState(false)
    const radius = satellite.radius * scale.radius
    const orbitPlaneQuaternion = useMemo(() => parentOrbitPlaneQuaternion.clone().invert(), [parentOrbitPlaneQuaternion])
    const axisQuaternion = useMemo(() => getAxisQuaternion(getLocalPoleVector(satellite.poleDirection, IDENTITY_QUATERNION)), [satellite.poleDirection])
    const initialState = useMemo(() => getCalculatedSatelliteState(satellite.name, new Date(J2000_EPOCH_UTC))!, [satellite.name])

    useFrame(() => {
        if (!groupRef.current) {
            return
        }

        const at = simTimeRef.current
        const state = getCalculatedSatelliteState(satellite.name, at)!
        frameRef.current?.quaternion.copy(parentOrbitPlaneQuaternion).invert()
        if (pathRef.current) {
            const orbit = getSatelliteOrbitState(satellite, at)
            pathRef.current.quaternion.copy(getOrbitFrameQuaternion(orbit.plane, parentPoleDirection))
            pathRef.current.rotateY(orbit.argumentOfPeriapsis)
        }
        groupRef.current.position.set(state.position.x, state.position.y, state.position.z).multiplyScalar(scale.distance)

        if (focusTargetRef) {
            groupRef.current.getWorldPosition(worldPositionRef.current)
            if (focusTargetRef.current) {
                focusTargetRef.current.copy(worldPositionRef.current)
                return
            }

            focusTargetRef.current = worldPositionRef.current.clone()
        }
    })

    return (
        <group ref={frameRef} quaternion={orbitPlaneQuaternion}>
            <group ref={pathRef}>
                <EllipseOrbit
                    focusedBody={isSelected ? groupRef : undefined}
                    semiMajorAxis={satellite.distance * scale.distance}
                    eccentricity={satellite.orbitPhase.eccentricity}
                    color={satellite.color}
                    opacity={orbitOpacity ?? (dimOrbit ? 0.18 : 0.72)}
                />
            </group>

            <group
                ref={groupRef}
                position={[
                    scale.distance * initialState.position.x,
                    scale.distance * initialState.position.y,
                    scale.distance * initialState.position.z,
                ]}
            >
                <mesh
                    onPointerOver={() => setHovered(true)}
                    onPointerOut={() => setHovered(false)}
                    onClick={() => onSelect(satellite)}
                >
                    <sphereGeometry args={[radius, 16, 16]} />
                    <meshStandardMaterial
                        color={satellite.color}
                        roughness={0.9}
                        emissive={satellite.color}
                        emissiveIntensity={hovered || isSelected ? 0.3 : 0.1}
                    />
                </mesh>

                <group ref={axisRef} quaternion={axisQuaternion}>
                    <AxialTiltIndicator
                        radius={radius}
                        quaternion={IDENTITY_QUATERNION}
                        highlighted={hovered || isSelected}
                    />
                </group>

                <Html
                    position={[0, getObjectLabelOffset(radius), 0]}
                    style={{
                        pointerEvents: "auto",
                        userSelect: "none",
                        transform: "translate(-50%, -100%)",
                    }}
                >
                    <div
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap backdrop-blur-sm border border-border/40 ${isSelected ? "bg-primary text-primary-foreground" : "bg-card/70 text-muted-foreground"}`}
                        style={{ cursor: "pointer" }}
                        onClick={(event) => {
                            event.stopPropagation()
                            onSelect(satellite)
                        }}
                    >
                        {satellite.name}
                    </div>
                </Html>
            </group>
        </group>
    )
}
