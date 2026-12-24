import { expect, it, vi } from "vitest"
import { Vector3, type Line } from "three"
import { COMETS } from "@/lib/comet-data"
import { PROBES } from "@/lib/probe-data"
import { getCometOrbitPosition } from "@/lib/comet-angle"
import { getProbeTrajectoryPosition } from "@/lib/probe-angle"
import { ASTRONOMICAL_UNIT } from "@/lib/orbit"
import { GalacticTrail } from "./galactic-trail"

vi.mock("react", async importOriginal => ({
    ...await importOriginal<typeof import("react")>(),
    useMemo: (create: () => unknown) => create(),
    useEffect: () => {},
}))
const frames = vi.hoisted(() => [] as Array<() => void>)
vi.mock("@react-three/fiber", () => ({ useFrame: (frame: () => void) => frames.push(frame) }))

it.each([...COMETS, ...PROBES])("anchors the galactic trail to $name and retains history", body => {
    const clock = { current: new Date("2026-05-01T00:00:00Z") }
    const start = clock.current.getTime()
    const line: Line = GalacticTrail({ body, clock, start, dim: false }).props.object
    const frame = frames.pop()!
    frame()
    const points = line.geometry.getAttribute("position")
    const count = line.geometry.drawRange.count
    const oldest = new Vector3().fromBufferAttribute(points, 0)
    clock.current = new Date("2028-06-01T00:00:00Z")
    frame()
    expect(line.geometry.drawRange.count).toBeGreaterThan(count)
    expect(new Vector3().fromBufferAttribute(points, 0)).toEqual(oldest)
    const head = new Vector3().fromBufferAttribute(points, line.geometry.drawRange.count - 1).add(line.position)
    const position = "escapeTrajectory" in body
        ? getProbeTrajectoryPosition(body, clock.current)
        : getCometOrbitPosition(body, clock.current)
    const expected = new Vector3(position.x, position.y, position.z).multiplyScalar(body.distance / ASTRONOMICAL_UNIT)
    expect(head.distanceTo(expected)).toBeLessThan(0.002)
    if ("escapeTrajectory" in body) {
        clock.current = new Date("1970-01-01")
        frame()
        expect(line.geometry.drawRange.count).toBe(0)
    }
})
