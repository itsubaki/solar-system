"use client"

import { Html } from "@react-three/drei"
import { useFrame } from "@react-three/fiber"
import { useMemo, useRef, useState } from "react"
import { Group, Vector3 } from "three"
import type { Mesh } from "three"
import type { CometData } from "@/lib/comet-data"
import { getCometOrbitPosition } from "@/lib/comet-angle"
import { ASTRONOMICAL_UNIT, degToRad } from "@/lib/orbit"
import { getOrbitPlaneQuaternion, getObjectLabelOffset, type FocusTargetRef } from "./orbit"
import { EllipseOrbit } from "./ellipse-orbit"

export function Comet({
    data,
    onSelect,
    isSelected,
    galaxy = false,
    dimOrbit,
    focusTargetRef,
    simTimeRef,
    scale,
}: {
    data: CometData
    onSelect: (comet: CometData | null) => void
    isSelected: boolean
    galaxy?: boolean
    dimOrbit: boolean
    focusTargetRef?: FocusTargetRef | null
    simTimeRef: { current: Date }
    scale: {
        distance: number
        radius: number
    }
}) {
    const groupRef = useRef<Group>(null)
    const cometRef = useRef<Mesh>(null)
    const worldPositionRef = useRef(new Vector3())
    const [hovered, setHovered] = useState(false)
    const distance = data.distance * scale.distance
    const radius = data.displayRadius * scale.radius
    const initialOrbitPosition = useMemo(() => getCometOrbitPosition(data), [data])
    const { eccentricity, perihelionDistanceAu, argumentOfPerihelion } = data.orbitalElements
    const plane = useMemo(() => getOrbitPlaneQuaternion(data.orbitPlane), [data.orbitPlane])

    useFrame(() => {
        if (groupRef.current) {
            const orbitPosition = getCometOrbitPosition(data, simTimeRef.current)
            groupRef.current.position.set(
                distance * orbitPosition.x,
                distance * orbitPosition.y,
                distance * orbitPosition.z
            )
        }

        if (focusTargetRef && cometRef.current) {
            cometRef.current.getWorldPosition(worldPositionRef.current)
            if (focusTargetRef.current) {
                focusTargetRef.current.copy(worldPositionRef.current)
                return
            }

            focusTargetRef.current = worldPositionRef.current.clone()
        }
    })

    return (
        <>
            <group visible={!galaxy} quaternion={plane}>
                <group rotation-y={degToRad(argumentOfPerihelion)}>
                    <EllipseOrbit
                        focusedBody={isSelected ? groupRef : undefined}
                        semiMajorAxis={perihelionDistanceAu * ASTRONOMICAL_UNIT * scale.distance / (1 - eccentricity)}
                        eccentricity={eccentricity}
                        color={data.color}
                        opacity={dimOrbit ? 0.18 : 0.72}
                    />
                </group>
            </group>

            <group
                ref={groupRef}
                position={[
                    distance * initialOrbitPosition.x,
                    distance * initialOrbitPosition.y,
                    distance * initialOrbitPosition.z,
                ]}
            >
                <mesh
                    ref={cometRef}
                    onPointerOver={() => setHovered(true)}
                    onPointerOut={() => setHovered(false)}
                    onClick={() => onSelect(data)}
                >
                    <sphereGeometry args={[radius, 16, 16]} />
                    <meshStandardMaterial
                        color={data.color}
                        emissive={data.emissive || data.color}
                        emissiveIntensity={hovered || isSelected ? 0.45 : data.emissiveIntensity ?? 0.18}
                        roughness={0.9}
                        metalness={0.02}
                    />
                </mesh>

                <Html
                    position={[0, getObjectLabelOffset(radius), 0]}
                    style={{
                        pointerEvents: "auto",
                        userSelect: "none",
                        transform: "translate(-50%, -100%)",
                    }}
                >
                    <div
                        className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap transition-all ${isSelected
                            ? "bg-primary text-primary-foreground"
                            : "bg-card/80 text-card-foreground backdrop-blur-sm"
                            }`}
                        style={{ cursor: "pointer" }}
                        onClick={(event) => {
                            event.stopPropagation()
                            onSelect(data)
                        }}
                    >
                        {data.name}
                    </div>
                </Html>
            </group>
        </>
    )
}
