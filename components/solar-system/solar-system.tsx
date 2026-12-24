"use client"

import { ChevronDown, ChevronLeft, ChevronRight, FastForward, Scaling, SlidersHorizontal } from "lucide-react"
import { Suspense, useState, useEffect, useMemo, useRef, useCallback } from "react"
import { Canvas, useFrame } from "@react-three/fiber"
import { PerspectiveCamera } from "@react-three/drei"
import { Vector3 } from "three"
import {
    DEFAULT_CAMERA_DISTANCE,
    DEFAULT_CAMERA_POSITION_ARRAY,
    ZOOM_SLIDER_MAX,
    ZOOM_SLIDER_MIN,
    getCameraDistanceFromSliderValue,
    getZoomSliderValue,
    isShortcutBlockedTarget,
} from "@/lib/camera-controls"
import { ASTRONOMICAL_UNIT, MS_PER_DAY } from "@/lib/orbit"
import { PLANET_MODEL_START, PLANET_MODEL_END } from "@/lib/planet-elements"
import { installThreeConsoleFilter } from "@/lib/three-console"
import { PLANETS, DWARF_PLANETS, type PlanetData, type SatelliteData } from "@/lib/planet-data"
import { COMETS, type CometData } from "@/lib/comet-data"
import { PROBES, type ProbeData } from "@/lib/probe-data"
import { Clock } from "./clock"
import { Sun } from "./sun"
import { SunInfo } from "./sun-info"
import { GalacticTrail } from "./galactic-trail"
import { Planet } from "./planet"
import { PlanetInfo } from "./planet-info"
import { SatelliteInfo } from "./satellite-info"
import { Comet } from "./comet"
import { CometInfo } from "./comet-info"
import { Probe } from "./probe"
import { ProbeInfo } from "./probe-info"
import { Stars } from "./stars"
import { PlanetOrbitControls } from "./orbit-controls"

// Canvas constructs Fiber's legacy clock before effects run.
if (typeof window !== "undefined") installThreeConsoleFilter()

type SelectedSatellite = SatelliteData & { parentPlanetName: string }

type SelectableTarget =
    | { type: "sun" }
    | { type: "planet"; planet: PlanetData }
    | { type: "satellite"; satellite: SelectedSatellite }
    | { type: "comet"; comet: CometData }
    | { type: "probe"; probe: ProbeData }

const ORBIT_SPEED_OPTIONS = [
    { label: "Real-time", multiplier: 1 },
    { label: "1 min / sec", multiplier: 60 },
    { label: "1 hour / sec", multiplier: 3600 },
    { label: "1 day / sec", multiplier: 86400 },
    { label: "1 week / sec", multiplier: 604800 },
    { label: "30 days / sec", multiplier: 2592000 },
    { label: "1 year / sec", multiplier: 31536000 },
] as const

type ObjectScaleOption = {
    scale: number
    label: string
    sup: string
}

const OBJECT_SCALE_OPTIONS: readonly ObjectScaleOption[] = [
    { scale: 1, label: "x1", sup: "0" },
    { scale: 1000, label: "x1,000", sup: "9" },
    { scale: 2000, label: "x2,000", sup: "9.903" },
    { scale: 3000, label: "x3,000", sup: "10.431" },
]

const DEFAULT_CAMERA_TARGET = new Vector3(0, 0, 0)
const DWARF_PLANET_NAMES = new Set(DWARF_PLANETS.map((planet) => planet.name))

function getVisiblePlanets(showDwarfPlanets: boolean) {
    return [...(showDwarfPlanets ? [...PLANETS, ...DWARF_PLANETS] : PLANETS)]
        .sort((leftPlanet, rightPlanet) => leftPlanet.distance - rightPlanet.distance)
}

function getSelectableTargets(
    planets: PlanetData[],
    showSatellites: boolean,
    showComets: boolean,
    showProbes: boolean
): SelectableTarget[] {
    const targets: SelectableTarget[] = [{ type: "sun" as const }]

    targets.push(...planets.flatMap((planet) => {
        const targets: SelectableTarget[] = [{ type: "planet", planet }]

        if (!showSatellites || !Array.isArray(planet.satellites)) {
            return targets
        }

        return [
            ...targets,
            ...planet.satellites.map((satellite) => ({
                type: "satellite" as const,
                satellite: {
                    ...satellite,
                    parentPlanetName: planet.name,
                },
            })),
        ]
    }))

    if (showComets) {
        targets.push(...COMETS.map((comet) => ({ type: "comet" as const, comet })))
    }

    if (showProbes) {
        targets.push(...PROBES.map((probe) => ({ type: "probe" as const, probe })))
    }

    return targets
}

function Scene({
    galaxy,
    selectedComet,
    selectedPlanet,
    selectedProbe,
    selectedSatellite,
    selectedSun,
    showDwarfPlanets,
    showComets,
    showProbes,
    onSelectComet,
    onSelectPlanet,
    onSelectProbe,
    onSelectSatellite,
    onSelectSun,
    objectScaleOption,
    desiredCameraDistance,
    onCameraDistanceChange,
    onDesiredCameraDistanceChange,
    simTimeRef,
    orbitEpoch,
}: {
    selectedComet: CometData | null
    selectedPlanet: PlanetData | null
    selectedProbe: ProbeData | null
    selectedSatellite: SelectedSatellite | null
    selectedSun: boolean
    showDwarfPlanets: boolean
    showComets: boolean
    showProbes: boolean
    onSelectComet: (comet: CometData | null) => void
    onSelectPlanet: (planet: PlanetData | null) => void
    onSelectProbe: (probe: ProbeData | null) => void
    onSelectSatellite: (satellite: SelectedSatellite) => void
    onSelectSun: () => void
    objectScaleOption: ObjectScaleOption
    desiredCameraDistance: number | null
    onCameraDistanceChange: (distance: number) => void
    onDesiredCameraDistanceChange: (distance: number) => void
    simTimeRef: { current: Date }
    galaxy: number | null
    orbitEpoch: Date
}) {
    const visiblePlanets = useMemo(
        () => getVisiblePlanets(showDwarfPlanets),
        [showDwarfPlanets]
    )
    const hasSelection = selectedSun || !!selectedPlanet || !!selectedSatellite || !!selectedComet || !!selectedProbe
    const shouldDimOrbits = hasSelection && !selectedSun
    const focusedPlanetPositionRef = useRef<Vector3 | null>(null)
    const lastCameraDistanceRef = useRef(DEFAULT_CAMERA_DISTANCE)

    useFrame(({ camera }) => {
        const currentTarget = focusedPlanetPositionRef.current ?? DEFAULT_CAMERA_TARGET
        const nextCameraDistance = camera.position.distanceTo(currentTarget)
        if (Math.abs(nextCameraDistance - lastCameraDistanceRef.current) < 0.005) return

        lastCameraDistanceRef.current = nextCameraDistance
        onCameraDistanceChange(nextCameraDistance)
    })

    useEffect(() => {
        if (selectedSun) {
            if (focusedPlanetPositionRef.current) {
                focusedPlanetPositionRef.current.set(0, 0, 0)
            } else {
                focusedPlanetPositionRef.current = new Vector3(0, 0, 0)
            }
            return
        }

        if (selectedSun || selectedPlanet || selectedProbe || selectedComet || selectedSatellite) {
            return
        }

        if (focusedPlanetPositionRef.current) {
            focusedPlanetPositionRef.current.set(0, 0, 0)
            return
        }

        focusedPlanetPositionRef.current = new Vector3(0, 0, 0)
    }, [selectedComet, selectedPlanet, selectedProbe, selectedSatellite, selectedSun])

    return (
        <>
            <PerspectiveCamera
                makeDefault
                position={DEFAULT_CAMERA_POSITION_ARRAY}
                fov={60}
                near={0.001}
                far={galaxy !== null ? 50000 : 2000}
                onUpdate={(nextCamera) => nextCamera.lookAt(DEFAULT_CAMERA_TARGET)}
            />

            <PlanetOrbitControls
                focusTarget={focusedPlanetPositionRef}
                desiredCameraDistance={desiredCameraDistance}
                onDesiredCameraDistanceChange={onDesiredCameraDistanceChange}
            />

            <Stars simTimeRef={simTimeRef} />

            {galaxy !== null && <GalacticTrail start={galaxy} clock={simTimeRef} dim={false} />}
            {galaxy !== null && visiblePlanets.map(planet => (
                <GalacticTrail start={galaxy} key={planet.name} body={planet} clock={simTimeRef}
                    dim={shouldDimOrbits && selectedPlanet?.name !== planet.name} />
            ))}
            <Sun
                onSelect={onSelectSun}
                focusTargetRef={focusedPlanetPositionRef}
                isSelected={selectedSun}
                scale={{
                    radius: 1 / ASTRONOMICAL_UNIT,
                }}
            />

            {visiblePlanets.map((planet) => (
                <Planet
                    key={planet.name}
                    galaxy={galaxy !== null}
                    data={planet}
                    onSelect={onSelectPlanet}
                    onSelectSatellite={onSelectSatellite}
                    selectedSatellite={selectedSatellite}
                    isSelected={selectedPlanet?.name === planet.name}
                    hasSelection={hasSelection}
                    dimOrbit={shouldDimOrbits && selectedPlanet?.name !== planet.name}
                    showSatellites={objectScaleOption.scale === 1}
                    focusTargetRef={selectedPlanet?.name === planet.name || selectedSatellite?.parentPlanetName === planet.name ? focusedPlanetPositionRef : null}
                    simTimeRef={simTimeRef}
                    orbitEpoch={orbitEpoch}
                    scale={{
                        distance: 1 / ASTRONOMICAL_UNIT,
                        radius: 1 / ASTRONOMICAL_UNIT * objectScaleOption.scale,
                    }}
                />
            ))}

            {galaxy !== null && showComets && COMETS.map(comet => (
                <GalacticTrail start={galaxy} key={comet.name} body={comet} clock={simTimeRef}
                    dim={shouldDimOrbits && selectedComet?.name !== comet.name} />
            ))}
            {showComets && COMETS.map((comet) => (
                <Comet
                    galaxy={galaxy !== null}
                    key={comet.name}
                    data={comet}
                    onSelect={onSelectComet}
                    isSelected={selectedComet?.name === comet.name}
                    dimOrbit={shouldDimOrbits && selectedComet?.name !== comet.name}
                    focusTargetRef={selectedComet?.name === comet.name ? focusedPlanetPositionRef : null}
                    simTimeRef={simTimeRef}
                    scale={{
                        distance: 1 / ASTRONOMICAL_UNIT,
                        radius: 1 / ASTRONOMICAL_UNIT * objectScaleOption.scale,
                    }}
                />
            ))}

            {galaxy !== null && showProbes && PROBES.map(probe => (
                <GalacticTrail start={galaxy} key={probe.name} body={probe} clock={simTimeRef}
                    dim={shouldDimOrbits && selectedProbe?.name !== probe.name} />
            ))}
            {showProbes && PROBES.map((probe) => (
                <Probe
                    galaxy={galaxy !== null}
                    key={probe.name}
                    data={probe}
                    onSelect={onSelectProbe}
                    isSelected={selectedProbe?.name === probe.name}
                    dimOrbit={shouldDimOrbits && selectedProbe?.name !== probe.name}
                    focusTargetRef={selectedProbe?.name === probe.name ? focusedPlanetPositionRef : null}
                    simTimeRef={simTimeRef}
                    scale={{
                        distance: 1 / ASTRONOMICAL_UNIT,
                        radius: 1 / ASTRONOMICAL_UNIT * objectScaleOption.scale,
                    }}
                />
            ))}

            <ambientLight intensity={0.05} />
        </>
    )
}

export function SolarSystem() {
    const [orbitSpeedIndex, setOrbitSpeedIndex] = useState(0)
    const [objectScaleIndex, setObjectScaleIndex] = useState(1)
    const [showDwarfPlanets, setShowDwarfPlanets] = useState(false)
    const [showComets, setShowComets] = useState(false)
    const [optionsOpen, setOptionsOpen] = useState(false)
    const [galaxy, setGalaxy] = useState<number | null>(null)
    const [showProbes, setShowProbes] = useState(false)
    const [showPlanetInfo, setShowPlanetInfo] = useState(false)
    const [selectedComet, setSelectedComet] = useState<CometData | null>(null)
    const [selectedPlanet, setSelectedPlanet] = useState<PlanetData | null>(null)
    const [selectedProbe, setSelectedProbe] = useState<ProbeData | null>(null)
    const [selectedSatellite, setSelectedSatellite] = useState<SelectedSatellite | null>(null)
    const [selectedSun, setSelectedSun] = useState(false)
    const [cameraDistance, setCameraDistance] = useState(DEFAULT_CAMERA_DISTANCE)
    const [desiredCameraDistance, setDesiredCameraDistance] = useState<number | null>(DEFAULT_CAMERA_DISTANCE)
    const [displaySimTime, setDisplaySimTime] = useState(() => new Date())
    const simTimeRef = useRef(displaySimTime)
    // Orbital elements change slowly; refresh the path and its plane together
    // once per simulated day without rebuilding geometry on every clock tick.
    const orbitDay = Math.floor(displaySimTime.getTime() / MS_PER_DAY)
    const orbitEpoch = useMemo(() => new Date(orbitDay * MS_PER_DAY), [orbitDay])
    const orbitSpeedScale = ORBIT_SPEED_OPTIONS[orbitSpeedIndex].multiplier
    const objectScaleOption = OBJECT_SCALE_OPTIONS[objectScaleIndex]
    const showSatellites = objectScaleOption.scale === 1
    const zoomSliderValue = getZoomSliderValue(desiredCameraDistance ?? cameraDistance)
    const zoomSliderThumbTop = `${((ZOOM_SLIDER_MAX - zoomSliderValue) / (ZOOM_SLIDER_MAX - ZOOM_SLIDER_MIN)) * 100}%`

    const visiblePlanets = useMemo(
        () => getVisiblePlanets(showDwarfPlanets),
        [showDwarfPlanets]
    )

    const selectableTargets = useMemo(
        () => getSelectableTargets(visiblePlanets, showSatellites, showComets, showProbes),
        [showComets, showProbes, showSatellites, visiblePlanets]
    )

    const handleCameraDistanceChange = useCallback((nextCameraDistance: number) => {
        setCameraDistance(nextCameraDistance)
    }, [])

    const handleDesiredCameraDistanceChange = useCallback((nextCameraDistance: number) => {
        setDesiredCameraDistance(nextCameraDistance)
    }, [])

    const selectTarget = useCallback((target: SelectableTarget) => {
        if (target.type === "sun") {
            setSelectedComet(null)
            setSelectedProbe(null)
            setSelectedSun(true)
            setSelectedPlanet(null)
            setSelectedSatellite(null)
            return
        }

        setSelectedSun(false)

        if (target.type === "satellite") {
            setSelectedComet(null)
            setSelectedProbe(null)
            setSelectedPlanet(null)
            setSelectedSatellite(target.satellite)
            return
        }

        if (target.type === "planet") {
            setSelectedComet(null)
            setSelectedProbe(null)
            setSelectedSatellite(null)
            setSelectedPlanet(target.planet)
            return
        }

        setSelectedSatellite(null)
        setSelectedPlanet(null)

        if (target.type === "comet") {
            setSelectedProbe(null)
            setSelectedComet(target.comet)
            return
        }

        setSelectedComet(null)
        setSelectedProbe(target.probe)
    }, [])

    const getSelectedTargetIndex = useCallback(() => {
        if (selectedSun) {
            return selectableTargets.findIndex((target) => target.type === "sun")
        }

        if (selectedComet) {
            return selectableTargets.findIndex(
                (target) => target.type === "comet" && target.comet.name === selectedComet.name
            )
        }

        if (selectedProbe) {
            return selectableTargets.findIndex(
                (target) => target.type === "probe" && target.probe.name === selectedProbe.name
            )
        }

        if (selectedSatellite) {
            return selectableTargets.findIndex(
                (target) =>
                    target.type === "satellite" &&
                    target.satellite.name === selectedSatellite.name &&
                    target.satellite.parentPlanetName === selectedSatellite.parentPlanetName
            )
        }

        if (selectedPlanet) {
            return selectableTargets.findIndex(
                (target) => target.type === "planet" && target.planet.name === selectedPlanet.name
            )
        }

        return -1
    }, [selectableTargets, selectedComet, selectedPlanet, selectedProbe, selectedSatellite, selectedSun])

    const toggleComets = useCallback(() => {
        setShowComets((prev) => {
            const next = !prev
            if (!next) {
                setSelectedComet(null)
                if (selectedComet) {
                    setShowPlanetInfo(false)
                }
            }
            return next
        })
    }, [selectedComet])

    const toggleDwarfPlanets = useCallback(() => {
        setShowDwarfPlanets((prev) => {
            const next = !prev
            if (!next && selectedPlanet && DWARF_PLANET_NAMES.has(selectedPlanet.name)) {
                setSelectedPlanet(null)
                setSelectedSatellite(null)
                setShowPlanetInfo(false)
            }
            return next
        })
    }, [selectedPlanet])

    const updateObjectScaleIndex = useCallback((updater: (prev: number) => number) => {
        setObjectScaleIndex((prev) => {
            const next = updater(prev)
            if (OBJECT_SCALE_OPTIONS[next].scale !== 1) {
                setSelectedSatellite(null)
                if (selectedSatellite) {
                    setShowPlanetInfo(false)
                }
            }
            return next
        })
    }, [selectedSatellite])

    const toggleProbes = useCallback(() => {
        setShowProbes((prev) => {
            const next = !prev
            if (!next) {
                setSelectedProbe(null)
                if (selectedProbe) {
                    setShowPlanetInfo(false)
                }
            }
            return next
        })
    }, [selectedProbe])

    const selectNextTarget = useCallback(() => {
        if (selectableTargets.length === 0) return

        let nextIndex = 0
        const currentIndex = getSelectedTargetIndex()
        if (currentIndex >= 0) {
            nextIndex = (currentIndex + 1) % selectableTargets.length
        }

        selectTarget(selectableTargets[nextIndex])
    }, [getSelectedTargetIndex, selectTarget, selectableTargets])

    const selectPrevTarget = useCallback(() => {
        if (selectableTargets.length === 0) return

        let previousIndex = selectableTargets.length - 1
        const currentIndex = getSelectedTargetIndex()
        if (currentIndex >= 0) {
            previousIndex = (currentIndex - 1 + selectableTargets.length) % selectableTargets.length
        }

        selectTarget(selectableTargets[previousIndex])
    }, [getSelectedTargetIndex, selectTarget, selectableTargets])

    useEffect(() => {
        let frameId: number
        let lastReal = Date.now()
        let lastPublished = lastReal

        const tick = () => {
            const now = Date.now()
            const elapsedMilliseconds = now - lastReal
            lastReal = now

            simTimeRef.current = new Date(Math.max(PLANET_MODEL_START, Math.min(PLANET_MODEL_END,
                simTimeRef.current.getTime() + elapsedMilliseconds * orbitSpeedScale)))

            if (now - lastPublished >= 250) {
                lastPublished = now
                setDisplaySimTime(new Date(simTimeRef.current.getTime()))
            }

            frameId = requestAnimationFrame(tick)
        }

        frameId = requestAnimationFrame(tick)

        return () => {
            cancelAnimationFrame(frameId)
        }
    }, [orbitSpeedScale])

    const toggleGalaxy = useCallback(() => {
        const now = simTimeRef.current.getTime()
        setGalaxy(value => value === null ? now : null)
    }, [])

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            const activeElement = document.activeElement
            const isTypingTarget = isShortcutBlockedTarget(activeElement)
            if (isTypingTarget || event.metaKey || event.ctrlKey || event.altKey) return

            switch (event.key) {
                case "R":
                    event.preventDefault();
                    setSelectedComet(null);
                    setSelectedPlanet(null);
                    setSelectedProbe(null);
                    setSelectedSatellite(null);
                    setSelectedSun(false);
                    setShowPlanetInfo(false);
                    break;
                case ">":
                    event.preventDefault();
                    selectNextTarget();
                    break;
                case "<":
                    event.preventDefault();
                    selectPrevTarget();
                    break;
                case "a":
                    event.preventDefault();
                    setOrbitSpeedIndex((prev) => Math.max(0, prev - 1));
                    break;
                case "s":
                    event.preventDefault();
                    setOrbitSpeedIndex((prev) => Math.min(ORBIT_SPEED_OPTIONS.length - 1, prev + 1));
                    break;
                case "z":
                    event.preventDefault();
                    updateObjectScaleIndex((prev) => Math.max(0, prev - 1));
                    break;
                case "x":
                    event.preventDefault();
                    updateObjectScaleIndex((prev) => Math.min(OBJECT_SCALE_OPTIONS.length - 1, prev + 1));
                    break;
                case "c":
                    event.preventDefault();
                    toggleComets();
                    break;
                case "d":
                    event.preventDefault();
                    toggleDwarfPlanets();
                    break;
                case "g": {
                    event.preventDefault();
                    if (event.repeat) break;
                    toggleGalaxy();
                    break;
                }
                case "p":
                    event.preventDefault();
                    toggleProbes();
                    break;
                default:
                    break;
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [selectNextTarget, selectPrevTarget, toggleComets, toggleDwarfPlanets, toggleGalaxy, toggleProbes, updateObjectScaleIndex]);

    return (
        <div className="relative w-full h-[100dvh] overflow-hidden bg-background">
            <div
                className="absolute left-1/2 z-10 -translate-x-1/2 text-center select-none"
                style={{
                    top: "calc(env(safe-area-inset-top) + 1.5rem)",
                }}
            >
                <h1 className="text-2xl md:text-3xl font-bold text-foreground tracking-tight">
                    Solar System
                </h1>

                <button
                    type="button"
                    className="mt-1 inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/20 bg-zinc-950/75 px-3 text-xs text-white/80 backdrop-blur-md transition-colors active:bg-zinc-800 focus-visible:outline-cyan-300"
                    aria-label="Change object scale"
                    onClick={() => updateObjectScaleIndex((prev) => (prev + 1) % OBJECT_SCALE_OPTIONS.length)}
                >
                    <Scaling size={16} aria-hidden="true" />
                    Object scale
                    <span className="font-semibold tabular-nums text-cyan-300">{objectScaleOption.label}</span>
                    <span className="border-l border-white/20 pl-2 text-white/60">Volume x10<sup>{objectScaleOption.sup}</sup></span>
                </button>
            </div>

            <div
                className="absolute left-0 top-0 z-50 m-4 rounded-xl bg-transparent p-4 text-xs text-card-foreground pointer-events-none select-none hidden sm:block"
                style={{ maxWidth: 260 }}
            >
                <div className="font-semibold mb-2">Shortcuts</div>
                <ul className="space-y-1">
                    <li><b>Arrow keys</b>: Rotate camera</li>
                    <li><b>r</b> / <b>R</b>: Reset</li>
                    <li><b>+</b> / <b>-</b>: Zoom</li>
                    <li><b>&lt;</b> / <b>&gt;</b>: Move</li>
                    <li><b>a</b> / <b>s</b>: Orbit speed</li>
                    <li><b>z</b> / <b>x</b>: Object scale</li>
                    <li><b>d</b>: Dwarfs</li>
                    <li><b>c</b>: Comets</li>
                    <li><b>g</b>: Galactic trails</li>
                    <li><b>p</b>: Probes</li>
                </ul>
            </div>

            <button
                aria-label="Previous target"
                className="absolute left-1 top-1/2 z-50 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-zinc-950/65 text-white backdrop-blur-sm transition-colors active:bg-cyan-400/20 focus-visible:outline-cyan-300 sm:hidden"
                onClick={selectPrevTarget}
                tabIndex={0}
            >
                <ChevronLeft size={24} aria-hidden="true" />
            </button>

            <button
                aria-label="Next target"
                className="absolute right-1 top-1/2 z-50 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-zinc-950/65 text-white backdrop-blur-sm transition-colors active:bg-cyan-400/20 focus-visible:outline-cyan-300 sm:hidden"
                onClick={selectNextTarget}
                tabIndex={0}
            >
                <ChevronRight size={24} aria-hidden="true" />
            </button>

            <div
                className="absolute bottom-0 left-0 z-40 flex items-end gap-1 sm:hidden"
                style={{
                    left: "calc(env(safe-area-inset-left) + 0.25rem)",
                    bottom: "calc(env(safe-area-inset-bottom) + 2.5rem)",
                }}
            >
                <div className="flex h-[186px] w-11 flex-col items-center justify-between py-1 text-xl text-white select-none">
                    <span aria-hidden="true" className="leading-none">+</span>
                    <div className="relative flex h-32 w-full items-center justify-center">
                        <div className="pointer-events-none absolute h-full w-0.5 rounded-full bg-white/30" />
                        <div
                            className="pointer-events-none absolute h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white shadow-md"
                            style={{ top: zoomSliderThumbTop }}
                        />
                        <input
                            type="range"
                            min={ZOOM_SLIDER_MIN}
                            max={ZOOM_SLIDER_MAX}
                            step={1}
                            aria-label="Zoom"
                            className="absolute h-11 w-32 -rotate-90 touch-none appearance-none opacity-0"
                            value={zoomSliderValue}
                            onChange={(event) => {
                                setDesiredCameraDistance(
                                    getCameraDistanceFromSliderValue(Number(event.target.value))
                                )
                            }}
                        />
                    </div>
                    <span aria-hidden="true" className="leading-none">−</span>
                </div>

                <div className="flex flex-col items-start gap-1.5">
                    <div
                        id="mobile-display-options"
                        hidden={!optionsOpen}
                        role="group"
                        aria-label="Display options"
                        className="w-32 rounded-2xl border border-white/25 bg-zinc-950/75 p-1 shadow-lg backdrop-blur-md"
                    >
                        <MobileToggle
                            label="Dwarfs"
                            active={showDwarfPlanets}
                            toggle={toggleDwarfPlanets}
                            icon="M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M7 9a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M13 15a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0 M15 7h.1 M8 16h.1"
                        />
                        <MobileToggle
                            label="Comets"
                            active={showComets}
                            toggle={toggleComets}
                            icon="M3 16a5 5 0 1 0 10 0 5 5 0 1 0-10 0 M5 12 20 3 M11 20l10-10 M13 12l7-5"
                        />
                        <MobileToggle
                            label="Probes"
                            active={showProbes}
                            toggle={toggleProbes}
                            icon="M9 7h6v10H9z M2 9h7v6H2z M15 9h7v6h-7z M5.5 9v6 M18.5 9v6 M12 7V3 M10 20h4 M12 17v3"
                        />
                        <MobileToggle
                            label="Trails"
                            active={galaxy !== null}
                            toggle={toggleGalaxy}
                            icon="M5 20C-3 15 6 4 15 5c9 1 4 12-4 11-5-.6-2-6 2-5 M19 4c8 5-1 16-10 15-9-1-4-12 4-11 5 .6 2 6-2 5"
                        />
                    </div>
                    <button
                        type="button"
                        aria-label={optionsOpen ? "Hide display options" : "Show display options"}
                        aria-expanded={optionsOpen}
                        aria-controls="mobile-display-options"
                        onClick={() => setOptionsOpen(open => !open)}
                        className="flex h-11 items-center justify-center gap-2 rounded-full border border-white/25 bg-zinc-950/75 px-3 text-sm font-medium text-white/90 backdrop-blur-md active:bg-zinc-800"
                    >
                        {optionsOpen ? (
                            <ChevronDown size={20} aria-hidden="true" />
                        ) : (
                            <>
                                <SlidersHorizontal size={18} aria-hidden="true" />
                                Display
                            </>
                        )}
                    </button>
                </div>
            </div>

            <div
                className="absolute inset-0 z-0"
                style={{
                    paddingTop: "env(safe-area-inset-top)",
                    paddingRight: "env(safe-area-inset-right)",
                    paddingBottom: "env(safe-area-inset-bottom)",
                    paddingLeft: "env(safe-area-inset-left)",
                    touchAction: "none",
                }}
            >
                <Canvas className="size-full touch-none">
                    <Suspense fallback={null}>
                        <Scene
                            galaxy={galaxy}
                            selectedComet={selectedComet}
                            selectedPlanet={selectedPlanet}
                            selectedProbe={selectedProbe}
                            selectedSatellite={selectedSatellite}
                            selectedSun={selectedSun}
                            showDwarfPlanets={showDwarfPlanets}
                            showComets={showComets}
                            showProbes={showProbes}
                            onSelectSun={() => {
                                if (selectedSun) {
                                    setShowPlanetInfo((prev) => !prev)
                                } else {
                                    setSelectedComet(null)
                                    setSelectedPlanet(null)
                                    setSelectedProbe(null)
                                    setSelectedSatellite(null)
                                    setSelectedSun(true)
                                    setShowPlanetInfo(true)
                                }
                            }}
                            onSelectComet={(comet) => {
                                if (comet && selectedComet && comet.name === selectedComet.name) {
                                    setShowPlanetInfo((prev) => !prev);
                                } else {
                                    setSelectedComet(comet);
                                    setSelectedPlanet(null);
                                    setSelectedProbe(null);
                                    setSelectedSatellite(null);
                                    setSelectedSun(false);
                                    setShowPlanetInfo(!!comet);
                                }
                            }}
                            onSelectPlanet={(planet) => {
                                if (planet && selectedPlanet && planet.name === selectedPlanet.name) {
                                    setShowPlanetInfo((prev) => {
                                        if (prev) {
                                            return false;
                                        } else {
                                            return true;
                                        }
                                    });
                                } else {
                                    setSelectedComet(null);
                                    setSelectedPlanet(planet);
                                    setSelectedProbe(null);
                                    setSelectedSatellite(null);
                                    setSelectedSun(false);
                                    setShowPlanetInfo(!!planet);
                                }
                            }}
                            onSelectProbe={(probe) => {
                                if (probe && selectedProbe && probe.name === selectedProbe.name) {
                                    setShowPlanetInfo((prev) => {
                                        if (prev) {
                                            return false;
                                        } else {
                                            return true;
                                        }
                                    });
                                } else {
                                    setSelectedComet(null);
                                    setSelectedProbe(probe);
                                    setSelectedPlanet(null);
                                    setSelectedSatellite(null);
                                    setSelectedSun(false);
                                    setShowPlanetInfo(!!probe);
                                }
                            }}
                            onSelectSatellite={(satellite) => {
                                if (
                                    selectedSatellite &&
                                    satellite.name === selectedSatellite.name &&
                                    satellite.parentPlanetName === selectedSatellite.parentPlanetName
                                ) {
                                    setShowPlanetInfo((prev) => !prev)
                                } else {
                                    setSelectedComet(null)
                                    setSelectedProbe(null)
                                    setSelectedSun(false)
                                    setSelectedPlanet(null)
                                    setSelectedSatellite(satellite)
                                    setShowPlanetInfo(true)
                                }
                            }}
                            objectScaleOption={objectScaleOption}
                            desiredCameraDistance={desiredCameraDistance}
                            onCameraDistanceChange={handleCameraDistanceChange}
                            onDesiredCameraDistanceChange={handleDesiredCameraDistanceChange}
                            simTimeRef={simTimeRef}
                            orbitEpoch={orbitEpoch}
                        />
                    </Suspense>
                </Canvas>
            </div>

            {selectedSun && showPlanetInfo && (
                <div className="relative z-20">
                    <SunInfo onClose={() => setShowPlanetInfo(false)} />
                </div>
            )}

            {selectedSatellite && showPlanetInfo && (
                <div className="relative z-20">
                    <SatelliteInfo
                        satellite={selectedSatellite}
                        onClose={() => setShowPlanetInfo(false)}
                    />
                </div>
            )}

            {selectedPlanet && showPlanetInfo && (
                <div className="relative z-20">
                    <PlanetInfo
                        planet={selectedPlanet}
                        onClose={() => setShowPlanetInfo(false)}
                    />
                </div>
            )}

            {selectedComet && showPlanetInfo && (
                <div className="relative z-20">
                    <CometInfo
                        comet={selectedComet}
                        onClose={() => setShowPlanetInfo(false)}
                    />
                </div>
            )}

            {selectedProbe && showPlanetInfo && (
                <div className="relative z-20">
                    <ProbeInfo
                        probe={selectedProbe}
                        simTime={displaySimTime}
                        onClose={() => setShowPlanetInfo(false)}
                    />
                </div>
            )}

            <div
                className="absolute z-40 flex flex-col items-end gap-1"
                style={{
                    right: "calc(env(safe-area-inset-right) + 0.5rem)",
                    bottom: "calc(env(safe-area-inset-bottom) + 2.5rem)",
                }}
            >
                <Clock simTime={displaySimTime} />

                {displaySimTime.getTime() >= PLANET_MODEL_END && (
                    <p className="text-right text-[10px] text-muted-foreground" role="status">End of supported dates (3000)</p>
                )}

                <button
                    type="button"
                    className="inline-flex h-11 min-w-28 cursor-pointer items-center justify-center gap-2 rounded-full border border-cyan-300/25 bg-cyan-950/70 px-3 text-xs font-medium text-cyan-300 backdrop-blur-md transition-colors active:bg-cyan-900 focus-visible:outline-cyan-300"
                    aria-label="Change orbit speed"
                    onClick={() => setOrbitSpeedIndex((prev) => (prev + 1) % ORBIT_SPEED_OPTIONS.length)}
                >
                    <FastForward size={16} aria-hidden="true" />
                    {ORBIT_SPEED_OPTIONS[orbitSpeedIndex].label}
                </button>
            </div>

            <div
                className="absolute right-0 bottom-0 z-50 p-2 text-xs text-muted-foreground opacity-70 pointer-events-none select-none"
                style={{
                    right: "calc(env(safe-area-inset-right) + 0.5rem)",
                    bottom: "calc(env(safe-area-inset-bottom) + 0.3rem)",
                }}
            >
                Based on data from NASA/JPL and IPAC.
            </div>
        </div>
    )
}


function MobileToggle({ label, active, toggle, icon }: {
    label: string
    active: boolean
    toggle: () => void
    icon: string
}) {
    return (
        <button
            type="button"
            aria-pressed={active}
            onClick={toggle}
            className="relative flex h-11 w-full items-center gap-2.5 before:absolute before:inset-x-2 before:top-0 before:h-px before:bg-white/15 first:before:hidden aria-pressed:before:hidden [&[aria-pressed=true]+button]:before:hidden rounded-xl px-2.5 text-sm font-medium text-white/90 transition-colors focus-visible:outline-cyan-300 aria-pressed:bg-cyan-400/15 aria-pressed:text-cyan-300 aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-cyan-300/20"
        >
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d={icon} />
            </svg>
            {label}
        </button>
    )
}
