import { describe, expect, it, vi } from "vitest"
import { Group, Mesh, Quaternion, PerspectiveCamera, Vector3 } from "three"
import { ASTRONOMICAL_UNIT } from "../../lib/orbit"
import { PLANETS, DWARF_PLANETS } from "../../lib/planet-data"
import { getPlanetPositionKm } from "../../lib/body-position"
import { COMETS } from "../../lib/comet-data"
import { getCometOrbitPosition } from "../../lib/comet-angle"
import { Planet } from "./planet"
import { Comet } from "./comet"
import { EllipseOrbit } from "./ellipse-orbit"

vi.mock("react", async (importOriginal) => ({
    ...await importOriginal<typeof import("react")>(),
    useMemo: (create: () => unknown) => create(),
    useRef: (current: unknown) => ({ current }),
    useState: (value: unknown) => [value, vi.fn()],
}))
vi.mock("@react-three/drei", () => ({ Html: () => null }))
const frame = vi.hoisted(() => ({ render: () => {} }))
vi.mock("@react-three/fiber", () => ({ useFrame: (render: () => void) => { frame.render = render } }))

const scale = { distance: 1 / ASTRONOMICAL_UNIT, radius: 1 / ASTRONOMICAL_UNIT }
const props = { scale, isSelected: true, dimOrbit: false, onSelect: vi.fn() }

// Reconstruct the curve from the actual camera-relative uniforms rounded to
// GPU precision. The selected point should still be on it at x1, even at Sedna.
function checkCurve(group: React.JSX.Element, point: Vector3) {
    const rotation = Array.isArray(group.props.children) ? group.props.children[0] : group.props.children
    const orbit = rotation.props.children
    expect(orbit.type).toBe(EllipseOrbit)
    const element = EllipseOrbit(orbit.props)
    const mesh = new Mesh()
    mesh.scale.fromArray(element.props.scale)
    mesh.position.fromArray(element.props.position)
    const root = new Group()
    root.quaternion.copy(group.props.quaternion)
    const axes = new Group()
    root.add(axes)
    axes.add(mesh)
    if (rotation.props.ref) {
        const body = new Group()
        root.add(body)
        rotation.props.ref.current = axes
        group.props.children[1].props.ref.current = body
        frame.render()
        expect(body.getWorldPosition(new Vector3()).distanceTo(point) * ASTRONOMICAL_UNIT).toBeLessThan(0.001)
    } else {
        axes.rotateY(rotation.props["rotation-y"])
    }
    root.updateMatrixWorld()
    // Fitting the displayed orbit must keep the Sun at the focus.
    const focus = mesh.localToWorld(new Vector3(orbit.props.eccentricity, 0, 0))
    expect(focus.length() * ASTRONOMICAL_UNIT).toBeLessThan(0.001)
    const local = mesh.worldToLocal(point.clone())
    expect(local.y).toBeCloseTo(0, 10)
    expect(local.length()).toBeCloseTo(1, 10)

    const camera = new PerspectiveCamera()
    const gpu = ({ value }: { value: Vector3 }) => new Vector3().fromArray(value.toArray().map(Math.fround))
    // Aim obliquely so that the nearest point and the focused body differ.
    const body = orbit.props.focusedBody?.current
    if (body) {
        camera.position.set(0.003, 0.01, 0.002).applyQuaternion(axes.getWorldQuaternion(new Quaternion())).add(point)
        camera.lookAt(point)
        camera.updateMatrixWorld()
        element.props.onBeforeRender.call(mesh, { getDrawingBufferSize: vi.fn() }, null, camera)
        const { anchor } = element.props.children[1].props.uniforms
        const center = body.getWorldPosition(new Vector3()).applyMatrix4(camera.matrixWorldInverse)
        expect(gpu(anchor)).toEqual(gpu({ value: center }))
        expect(gpu(anchor).distanceTo(center) * ASTRONOMICAL_UNIT).toBeLessThan(0.1)
    }
    // Independently verify the general camera-relative path without focus.
    const unselected = EllipseOrbit({ ...orbit.props, focusedBody: undefined })
    camera.position.copy(point).add(new Vector3(0.004, 0.008, 0.004))
    camera.lookAt(point)
    camera.updateMatrixWorld()
    const eye = mesh.worldToLocal(camera.position.clone())
    const target = point.clone().applyMatrix4(camera.matrixWorldInverse)
    unselected.props.onBeforeRender.call(mesh, { getDrawingBufferSize: vi.fn() }, null, camera)
    const other = unselected.props.children[1].props.uniforms
    const t = Math.atan2(local.z, local.x) - Math.atan2(eye.z, eye.x)
    const rendered = gpu(other.anchor)
        .addScaledVector(gpu(other.tangent), Math.fround(Math.sin(t)))
        .addScaledVector(gpu(other.radial), Math.fround(-2 * Math.sin(t / 2) ** 2))
    expect(rendered.distanceTo(target) * ASTRONOMICAL_UNIT).toBeLessThan(1)
}

describe("camera-relative orbit shader", () => {
    it.each([...PLANETS, ...DWARF_PLANETS])("tracks the center of $name between daily updates", (data) => {
        for (const date of ["2027-01-08T00:00:00Z", "2027-02-04T00:00:00Z", "2026-12-27T23:59:59Z"]) {
            const at = new Date(date)
            const orbitEpoch = new Date(at)
            orbitEpoch.setUTCHours(0, 0, 0, 0)
            const group = Planet({ ...props, data, orbitEpoch, simTimeRef: { current: at },
                onSelectSatellite: vi.fn(), selectedSatellite: null, hasSelection: true, showSatellites: false })
            const { x, y, z } = getPlanetPositionKm(data, at)
            checkCurve(group, new Vector3(x, y, z).multiplyScalar(scale.distance))
        }
    })

    it.each(COMETS)("tracks $name at perihelion", (data) => {
        const at = new Date(data.orbitalElements.perihelionDate)
        const comet = Comet({ ...props, data, simTimeRef: { current: at } })
        const { x, y, z } = getCometOrbitPosition(data, at)
        checkCurve(comet.props.children[0], new Vector3(x, y, z).multiplyScalar(data.distance * scale.distance))
    })
})
