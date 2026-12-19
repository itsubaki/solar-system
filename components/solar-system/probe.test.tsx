import { describe, expect, it, vi } from "vitest"
import { BufferAttribute, BufferGeometry, Group, Vector3 } from "three"
import { ASTRONOMICAL_UNIT } from "../../lib/orbit"
import { PROBES } from "../../lib/probe-data"
import { getProbeTrajectoryPath, getProbeTrajectoryPosition } from "../../lib/probe-angle"
import { Probe } from "./probe"

const frame = vi.hoisted(() => ({ render: () => {} }))
vi.mock("@react-three/fiber", () => ({ useFrame: (render: () => void) => { frame.render = render } }))
vi.mock("@react-three/drei", () => ({ Html: () => null }))
vi.mock("react", async (importOriginal) => ({
    ...await importOriginal<typeof import("react")>(),
    useMemo: (create: () => unknown) => create(),
    useRef: (current: unknown) => ({ current }),
    useState: (value: unknown) => [value, vi.fn()],
}))

describe("probe guide lines at x1", () => {
    it.each(PROBES)("keeps $name at the middle vertex while the endpoints stay fixed", (data) => {
        const time = { current: new Date("2027-01-08T00:00:00Z") }
        const scale = { distance: 1 / ASTRONOMICAL_UNIT, radius: 1 / ASTRONOMICAL_UNIT }
        const element = Probe({ data, simTimeRef: time, scale, onSelect: vi.fn(), isSelected: true, dimOrbit: false })
        const group = new Group()
        element.props.ref.current = group
        const geometry = element.props.children[0].props.children[0]
        const [array, size] = geometry.props.children.props.args
        const vertices = new BufferAttribute(array, size)
        geometry.props.ref.current = new BufferGeometry().setAttribute("position", vertices)
        expect(array).toBeInstanceOf(Float32Array)
        expect(vertices.count).toBe(3)

        const distance = data.distance * scale.distance
        const endpoints = getProbeTrajectoryPath(data, 1)
        for (const year of [2027, 3000, 1900, 2026]) {
            time.current.setUTCFullYear(year)
            frame.render()
            const { x, y, z } = getProbeTrajectoryPosition(data, time.current)
            const center = new Vector3(x, y, z).multiplyScalar(distance)
            expect(group.position).toEqual(center)
            expect(new Vector3().fromBufferAttribute(vertices, 1)).toEqual(new Vector3())

            // Only the local offsets incur Float32 rounding, even at the 100,000 AU end.
            endpoints.forEach((point, index) => {
                const target = new Vector3(point.x, point.y, point.z).multiplyScalar(distance)
                const local = new Vector3().fromBufferAttribute(vertices, index * 2)
                expect(local.clone().add(center).distanceTo(target))
                    .toBeLessThanOrEqual(target.distanceTo(center) * 2 ** -24 + 1e-12)
            })
        }
    })
})
