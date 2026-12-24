import { useEffect, useMemo } from "react"
import { useFrame } from "@react-three/fiber"
import { BufferAttribute, BufferGeometry, Line, LineBasicMaterial, Vector3 } from "three"
import { getPlanetPositionKm } from "@/lib/body-position"
import { ASTRONOMICAL_UNIT, MS_PER_DAY } from "@/lib/orbit"
import { PLANET_MODEL_START, PLANET_MODEL_END } from "@/lib/planet-elements"
import { PLANETS, type PlanetData } from "@/lib/planet-data"
import { getCometOrbitPosition } from "@/lib/comet-angle"
import type { CometData } from "@/lib/comet-data"
import { getProbeTrajectoryPosition } from "@/lib/probe-angle"
import type { ProbeData } from "@/lib/probe-data"

const year = 365.25 * MS_PER_DAY
// Astropy Galactocentric v4.0 solar velocity (12.9, 245.6, 7.78) km/s,
// rotated from Galactic to J2000 ecliptic axes, then mapped to scene (X, Z, -Y).
// https://docs.astropy.org/en/stable/api/astropy.coordinates.Galactocentric.html
const travel = new Vector3(113.895, 214.401, 40.082)
    .multiplyScalar(year / 1000 / ASTRONOMICAL_UNIT)
// The Sun's trail spans the same history as the outermost major planet.
const longestPeriod = Math.max(...PLANETS.map(body => body.orbitalPeriod)) * MS_PER_DAY

type TrailBody = PlanetData | CometData | ProbeData

function getPositionAu(body: TrailBody | undefined, date: Date) {
    if (!body) return new Vector3()
    if ("escapeTrajectory" in body || "orbitalElements" in body) {
        const point = "escapeTrajectory" in body
            ? getProbeTrajectoryPosition(body, date)
            : getCometOrbitPosition(body, date)
        return new Vector3(point.x, point.y, point.z).multiplyScalar(body.distance / ASTRONOMICAL_UNIT)
    }
    const point = getPlanetPositionKm(body, date)
    return new Vector3(point.x, point.y, point.z).divideScalar(ASTRONOMICAL_UNIT)
}

export function GalacticTrail({ body, clock, dim, start }: {
    start: number
    body?: TrailBody
    clock: { current: Date }
    dim: boolean
}) {
    const period = body && "orbitalPeriod" in body ? body.orbitalPeriod * MS_PER_DAY : longestPeriod
    let origin = Math.max(PLANET_MODEL_START, start - 3 * period)
    let step = Math.max(year / 100, period / 120)
    if (body && "escapeTrajectory" in body) {
        // The constant-speed escape model clamps earlier positions to its start radius.
        const { referenceDate, referenceDistanceAu, startDistanceAu, speedAuPerYear } = body.escapeTrajectory
        origin = Date.parse(referenceDate) - (referenceDistanceAu - startDistanceAu) / speedAuPerYear * year
        step = year
    } else if (body && "orbitalElements" in body) {
        // Resolve fast perihelion passages even on long-period ellipses.
        step = MS_PER_DAY
    }
    const line = useMemo(() => {
        const segments = Math.ceil((PLANET_MODEL_END - origin) / step) + 1
        const geometry = new BufferGeometry()
        geometry.setDrawRange(0, 0)
        geometry.setAttribute("position", new BufferAttribute(new Float32Array(3 * (segments + 1)), 3))
        const trail = new Line(geometry, new LineBasicMaterial({
            color: body?.color ?? "#ffc060", transparent: true, depthWrite: false,
        }))
        trail.frustumCulled = false
        return trail
    }, [body, origin, step])

    useEffect(() => () => {
        line.geometry.dispose()
        line.material.dispose()
    }, [line])

    useFrame(() => {
        const now = clock.current.getTime()
        if (now < origin) {
            line.geometry.setDrawRange(0, 0)
            return
        }
        const points = line.geometry.getAttribute("position")
        // Store history in a fixed frame and translate it as the camera follows the Sun.
        line.position.copy(travel).multiplyScalar((origin - now) / year)
        line.material.setValues({ opacity: dim ? 0.18 : 0.75 })
        const complete = Math.max(0, Math.floor((now - origin) / step))
        const first = Math.min(Math.max(0, line.geometry.drawRange.count - 2), complete)
        line.geometry.setDrawRange(0, complete + 2)
        for (let i = first; i <= complete + 1; i++) {
            const sample = i > complete ? now : origin + i * step
            const position = getPositionAu(body, new Date(sample))
            const offset = (sample - origin) / year
            points.setXYZ(i,
                position.x + travel.x * offset,
                position.y + travel.y * offset,
                position.z + travel.z * offset)
        }
        if (points instanceof BufferAttribute) points.addUpdateRange(first * 3, (complete + 2 - first) * 3)
        points.needsUpdate = true
    })

    return <primitive object={line} />
}
