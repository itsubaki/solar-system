import { useEffect, useMemo } from "react"
import { useFrame } from "@react-three/fiber"
import { BufferAttribute, BufferGeometry, Line, LineBasicMaterial, Vector3 } from "three"
import { getPlanetPositionKm } from "@/lib/body-position"
import { ASTRONOMICAL_UNIT, MS_PER_DAY } from "@/lib/orbit"
import { PLANET_MODEL_START, PLANET_MODEL_END } from "@/lib/planet-elements"
import { PLANETS, type PlanetData } from "@/lib/planet-data"

// Follow the Sun over a short, nearly straight section of its galactic orbit.

const year = 365.25 * MS_PER_DAY
// Astropy Galactocentric v4.0 solar velocity (12.9, 245.6, 7.78) km/s,
// rotated from Galactic to J2000 ecliptic axes, then mapped to scene (X, Z, -Y).
// https://docs.astropy.org/en/stable/api/astropy.coordinates.Galactocentric.html
const travel = new Vector3(113.895, 214.401, 40.082)
    .multiplyScalar(year / 1000 / ASTRONOMICAL_UNIT)
// The Sun's trail spans the same history as the outermost major planet.
const longestPeriod = Math.max(...PLANETS.map(body => body.orbitalPeriod)) * MS_PER_DAY

export function GalacticTrail({ planet, clock, dim, start }: {
    start: number
    planet?: PlanetData
    clock: { current: Date }
    dim: boolean
}) {
    const period = planet ? planet.orbitalPeriod * MS_PER_DAY : longestPeriod
    const origin = Math.max(PLANET_MODEL_START, start - 3 * period)
    // Keep the inner planets smooth without oversampling centuries of outer orbits.
    const step = Math.max(year / 100, period / 120)
    const line = useMemo(() => {
        const segments = Math.ceil((PLANET_MODEL_END - origin) / step) + 1
        const geometry = new BufferGeometry()
        geometry.setAttribute("position", new BufferAttribute(new Float32Array(3 * (segments + 1)), 3))
        const trail = new Line(geometry, new LineBasicMaterial({
            color: planet?.color ?? "#ffc060", transparent: true, depthWrite: false,
        }))
        trail.frustumCulled = false
        return trail
    }, [planet, origin, step])

    useEffect(() => () => {
        line.geometry.dispose()
        line.material.dispose()
    }, [line])

    useFrame(() => {
        const now = clock.current.getTime()
        const points = line.geometry.getAttribute("position")
        // Store history in a fixed frame and translate it as the camera follows the Sun.
        line.position.copy(travel).multiplyScalar((origin - now) / year)
        line.material.opacity = dim ? 0.18 : 0.75
        const complete = Math.max(0, Math.floor((now - origin) / step))
        const first = Math.min(line.userData.complete ?? 0, complete)
        line.userData.complete = complete
        line.geometry.setDrawRange(0, complete + 2)
        for (let i = first; i <= complete + 1; i++) {
            const sample = i > complete ? now : origin + i * step
            const position = planet && getPlanetPositionKm(planet, new Date(sample))
            const offset = (sample - origin) / year
            points.setXYZ(i,
                (position?.x ?? 0) / ASTRONOMICAL_UNIT + travel.x * offset,
                (position?.y ?? 0) / ASTRONOMICAL_UNIT + travel.y * offset,
                (position?.z ?? 0) / ASTRONOMICAL_UNIT + travel.z * offset)
        }
        if (points instanceof BufferAttribute) points.addUpdateRange(first * 3, (complete + 2 - first) * 3)
        points.needsUpdate = true
    })

    return <primitive object={line} />
}
