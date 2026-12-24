"use client"

import { Html } from "@react-three/drei"
import { useFrame } from "@react-three/fiber"
import { useMemo, useRef, useState } from "react"
import { Vector3 } from "three"
import type { BufferGeometry, Group, Mesh } from "three"
import type { ProbeData } from "@/lib/probe-data"
import { getProbeTrajectoryPath, getProbeTrajectoryPosition } from "@/lib/probe-angle"
import { getObjectLabelOffset, type FocusTargetRef } from "./orbit"

export function Probe({
    data,
    onSelect,
    isSelected,
    galaxy = false,
    dimOrbit,
    focusTargetRef,
    simTimeRef,
    scale,
}: {
    data: ProbeData
    onSelect: (probe: ProbeData | null) => void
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
    const pathRef = useRef<BufferGeometry>(null)
    const probeRef = useRef<Mesh>(null)
    const worldPositionRef = useRef(new Vector3())
    const [hovered, setHovered] = useState(false)
    const distance = data.distance * scale.distance
    const radius = data.displayRadius * scale.radius
    const initialTrajectoryPosition = useMemo(() => getProbeTrajectoryPosition(data), [data])
    const [start, end] = useMemo(
        () => getProbeTrajectoryPath(data, 1).map(({ x, y, z }) => new Vector3(x, y, z).multiplyScalar(distance)),
        [data, distance]
    )
    const positions = useMemo(() => new Float32Array(3 * 3), [])

    useFrame(() => {
        if (groupRef.current) {
            const trajectoryPosition = getProbeTrajectoryPosition(data, simTimeRef.current)
            groupRef.current.position.set(
                distance * trajectoryPosition.x,
                distance * trajectoryPosition.y,
                distance * trajectoryPosition.z
            )

            // Subtract in double precision. The middle vertex stays exactly
            // at the probe's local origin even far from the Sun.
            const path = pathRef.current
            if (path) {
                const center = groupRef.current.position
                const vertices = path.getAttribute("position")
                vertices.setXYZ(0, start.x - center.x, start.y - center.y, start.z - center.z)
                vertices.setXYZ(2, end.x - center.x, end.y - center.y, end.z - center.z)
                vertices.needsUpdate = true
                path.computeBoundingSphere()
            }
        }

        if (focusTargetRef && probeRef.current) {
            probeRef.current.getWorldPosition(worldPositionRef.current)
            if (focusTargetRef.current) {
                focusTargetRef.current.copy(worldPositionRef.current)
                return
            }

            focusTargetRef.current = worldPositionRef.current.clone()
        }
    })

    return (
        <group
            ref={groupRef}
            position={[
                distance * initialTrajectoryPosition.x,
                distance * initialTrajectoryPosition.y,
                distance * initialTrajectoryPosition.z,
            ]}
        >
            {!galaxy && (
                <line>
                    <bufferGeometry ref={pathRef}>
                        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
                    </bufferGeometry>
                    <lineBasicMaterial color={data.color} transparent opacity={dimOrbit ? 0.18 : 0.72} />
                </line>
            )}

            <mesh
                ref={probeRef}
                onPointerOver={() => setHovered(true)}
                onPointerOut={() => setHovered(false)}
                onClick={() => onSelect(data)}
            >
                <sphereGeometry args={[radius, 16, 16]} />
                <meshStandardMaterial
                    color={data.color}
                    emissive={data.emissive || data.color}
                    emissiveIntensity={hovered || isSelected ? 0.45 : data.emissiveIntensity ?? 0.15}
                    roughness={0.7}
                    metalness={0.2}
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
    )
}
