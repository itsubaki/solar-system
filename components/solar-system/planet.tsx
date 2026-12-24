"use client"

import { useRef, useState, useMemo } from "react"
import { useFrame } from "@react-three/fiber"
import { Html } from "@react-three/drei"
import { DoubleSide, Quaternion, Vector3, Color } from "three"
import type { Group, Mesh } from "three"
import type { PlanetData, SatelliteData } from "@/lib/planet-data"
import { degToRad } from "@/lib/orbit"
import { getPlanetElements, getPlanetOrbitPlane, getPlanetOrbitPosition } from "@/lib/planet-angle"
import { getPlanetPositionKm } from "@/lib/body-position"
import { ringVertexShader, ringFragmentShader } from "@/lib/ring-shader"
import { AxialTiltIndicator, getAxisQuaternion, getLocalPoleVector, getObjectLabelOffset, getOrbitPlaneQuaternion, getRingQuaternion, type FocusTargetRef } from "./orbit"
import { EllipseOrbit } from "./ellipse-orbit"
import { Satellite } from "./satellite"

export function Planet({
    data,
    onSelect,
    onSelectSatellite,
    selectedSatellite,
    isSelected,
    hasSelection,
    galaxy = false,
    dimOrbit,
    showSatellites,
    focusTargetRef,
    simTimeRef,
    orbitEpoch,
    scale,
}: {
    data: PlanetData
    onSelect: (planet: PlanetData | null) => void
    onSelectSatellite: (satellite: SatelliteData & { parentPlanetName: string }) => void
    selectedSatellite: (SatelliteData & { parentPlanetName: string }) | null
    isSelected: boolean
    hasSelection: boolean
    galaxy?: boolean
    dimOrbit: boolean
    showSatellites: boolean
    focusTargetRef?: FocusTargetRef | null
    simTimeRef: { current: Date }
    orbitEpoch: Date
    scale: {
        distance: number,
        radius: number,
    }
}) {
    const groupRef = useRef<Group>(null)
    const orbitRef = useRef<Group>(null)
    const planetRef = useRef<Mesh>(null)
    const worldPositionRef = useRef(new Vector3())
    const localPositionRef = useRef(new Vector3())
    const satellites = useMemo(() => data.satellites?.map((satellite) => ({ ...satellite, parentPlanetName: data.name })), [data])
    const [hovered, setHovered] = useState(false)
    const distance = data.distance * scale.distance
    const radius = data.radius * scale.radius
    const initialOrbitPosition = useMemo(
        () => getPlanetOrbitPosition(data, orbitEpoch),
        [data, orbitEpoch]
    )
    const elements = useMemo(() => getPlanetElements(data, orbitEpoch), [data, orbitEpoch])
    const semiMajorAxis = distance * elements.semiMajorAxisScale
    const periapsis = useMemo(() => {
        const angle = degToRad(elements.longitudeOfPeriapsis - elements.longitudeOfAscendingNode)
        return new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle)
    }, [elements])
    const periapsisDirection = useMemo(() => new Vector3(1, 0, 0).applyQuaternion(periapsis), [periapsis])
    const direction = useRef(new Vector3())
    const planar = useRef(new Vector3())
    const ringUniforms = useMemo(
        () => data.rings?.map((ring) => ({
            innerColor: { value: new Color(ring.color) },
            outerColor: { value: new Color(ring.outerColor ?? "white") },
            innerAlpha: { value: ring.innerAlpha ?? 0.7 },
            outerAlpha: { value: ring.outerAlpha ?? 0.1 },
        })) ?? [],
        [data.rings]
    )
    const labelAnchorRadius = useMemo(
        () => Math.max(radius, ...(data.rings?.map((ring) => ring.outerRadius * scale.radius) ?? [])),
        [data.rings, radius, scale.radius]
    )
    const orbitPlaneQuaternion = useMemo(() => {
        return getOrbitPlaneQuaternion(getPlanetOrbitPlane(data, orbitEpoch))
    }, [data, orbitEpoch])
    const inverseOrbitPlaneQuaternion = useMemo(() => orbitPlaneQuaternion.clone().invert(), [orbitPlaneQuaternion])
    const localPoleVector = useMemo(() => {
        return getLocalPoleVector(data.poleDirection, orbitPlaneQuaternion)
    }, [data.poleDirection, orbitPlaneQuaternion])
    const axisQuaternion = useMemo(() => {
        return getAxisQuaternion(localPoleVector)
    }, [localPoleVector])
    const ringQuaternion = useMemo(() => {
        return getRingQuaternion(localPoleVector)
    }, [localPoleVector])

    let rotationSpeed = (2 * Math.PI) / (data.rotationPeriod * 10)
    useFrame((_, delta) => {
        if (groupRef.current) {
            const position = getPlanetPositionKm(data, simTimeRef.current)
            localPositionRef.current.set(position.x, position.y, position.z)
                .applyQuaternion(inverseOrbitPlaneQuaternion).multiplyScalar(scale.distance)
            groupRef.current.position.copy(localPositionRef.current)

            // The daily elements describe the Earth-Moon barycenter for Earth.
            // Fit the display ellipse to the current center without moving the
            // Sun from its focus or changing the simulated body positions.
            if (orbitRef.current) {
                const point = localPositionRef.current
                direction.current.copy(point).normalize()
                planar.current.set(point.x, 0, point.z).normalize()
                orbitRef.current.quaternion.setFromUnitVectors(planar.current, direction.current).multiply(periapsis)
                const e = elements.eccentricity
                const cosAnomaly = planar.current.dot(periapsisDirection)
                // r = a(1 - e²) / (1 + e cos ν)
                const a = point.length() * (1 + e * cosAnomaly) / (1 - e * e)
                orbitRef.current.scale.setScalar(a / semiMajorAxis)
            }
        }

        if (planetRef.current) {
            planetRef.current.rotation.y += delta * rotationSpeed
        }

        if (focusTargetRef && planetRef.current && isSelected) {
            planetRef.current.getWorldPosition(worldPositionRef.current)
            if (focusTargetRef.current) {
                focusTargetRef.current.copy(worldPositionRef.current)
                return
            }

            focusTargetRef.current = worldPositionRef.current.clone()
        }
    })
    return (
        <group quaternion={orbitPlaneQuaternion}>
            <group visible={!galaxy} ref={orbitRef} quaternion={periapsis}>
                <EllipseOrbit
                    focusedBody={isSelected ? groupRef : undefined}
                    semiMajorAxis={semiMajorAxis}
                    eccentricity={elements.eccentricity}
                    color={data.color}
                    opacity={dimOrbit ? 0.18 : 0.72}
                />
            </group>

            <group
                ref={groupRef}
                position={[
                    distance * initialOrbitPosition.x,
                    0,
                    distance * initialOrbitPosition.z,
                ]}
            >
                <group quaternion={axisQuaternion}>
                    <mesh
                        ref={planetRef}
                        onPointerOver={() => setHovered(true)}
                        onPointerOut={() => setHovered(false)}
                        onClick={() => {
                            onSelect(data)
                        }}
                    >
                        <sphereGeometry args={[radius, 32, 32]} />
                        <meshStandardMaterial
                            color={data.color}
                            emissive={data.emissive || data.color}
                            emissiveIntensity={hovered || isSelected ? 0.3 : 0.05}
                            roughness={0.8}
                            metalness={0.1}
                        />
                    </mesh>
                </group>

                <AxialTiltIndicator
                    radius={radius}
                    quaternion={axisQuaternion}
                    highlighted={hovered || isSelected}
                />

                {Array.isArray(data.rings) && (
                    <group quaternion={ringQuaternion}>
                        {data.rings.map((ring, i) => (
                            <mesh key={i}>
                                <ringGeometry args={[ring.innerRadius * scale.radius, ring.outerRadius * scale.radius, 64]} />
                                <shaderMaterial
                                    attach="material"
                                    vertexShader={ringVertexShader}
                                    fragmentShader={ringFragmentShader}
                                    transparent
                                    side={DoubleSide}
                                    uniforms={ringUniforms[i]}
                                />
                            </mesh>
                        ))}
                    </group>
                )}

                {showSatellites && satellites?.map((satellite) => (
                    <Satellite
                        key={`${data.name}-${satellite.name}`}
                        satellite={satellite}
                        parentPoleDirection={data.poleDirection}
                        parentOrbitPlaneQuaternion={orbitPlaneQuaternion}
                        onSelect={onSelectSatellite}
                        isSelected={selectedSatellite?.name === satellite.name && selectedSatellite.parentPlanetName === data.name}
                        dimOrbit={hasSelection && (selectedSatellite?.name !== satellite.name || selectedSatellite.parentPlanetName !== data.name)}
                        orbitOpacity={isSelected ? 1 : undefined}
                        focusTargetRef={selectedSatellite?.name === satellite.name && selectedSatellite.parentPlanetName === data.name ? focusTargetRef : null}
                        simTimeRef={simTimeRef}
                        scale={scale}
                    />
                ))}

                <Html
                    position={[0, getObjectLabelOffset(labelAnchorRadius), 0]}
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
                        onClick={(e) => {
                            e.stopPropagation();
                            onSelect(data);
                        }}
                    >
                        {data.name}
                    </div>
                </Html>
            </group>
        </group>
    )
}
