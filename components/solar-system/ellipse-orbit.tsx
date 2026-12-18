"use client"

import { useMemo, type RefObject } from "react"
import { Color, DoubleSide, Matrix4, Vector2, Vector3, type Mesh, type Group } from "three"
import { orbitFragmentShader, orbitVertexShader } from "@/lib/orbit-shader"

export function EllipseOrbit({ focusedBody, semiMajorAxis, eccentricity, color, opacity }: {
    focusedBody?: RefObject<Group | null>
    semiMajorAxis: number
    eccentricity: number
    color: string
    opacity: number
}) {
    const semiMinorAxis = semiMajorAxis * Math.sqrt(1 - eccentricity ** 2)
    const uniforms = useMemo(() => ({
        anchor: { value: new Vector3() },
        radial: { value: new Vector3() },
        tangent: { value: new Vector3() },
        resolution: { value: new Vector2() },
        lineColor: { value: new Color(color) },
        alpha: { value: opacity },
    }), [color, opacity])

    const prepare = useMemo(() => {
        const view = new Matrix4()
        const inverse = new Matrix4()
        const eye = new Vector3()
        const center = new Vector3()
        const beforeRender: Mesh["onBeforeRender"] = function (this: Mesh, renderer, _, camera) {
            // Subtract the camera position in double precision before upload.
            view.multiplyMatrices(camera.matrixWorldInverse, this.matrixWorld)
            eye.setFromMatrixPosition(inverse.copy(view).invert())
            const anchor = uniforms.anchor.value
            eye.y = 0
            if (eye.lengthSq() === 0) eye.x = 1
            eye.normalize()
            anchor.copy(eye).applyMatrix4(view)

            // At close range use exactly the same camera-relative translation
            // as the focused mesh. Its center is then t=0 even after Float32
            // upload. Keep the near-camera anchor when looking across the orbit.
            const body = focusedBody?.current
            if (body) {
                center.setFromMatrixPosition(body.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
                if (center.lengthSq() <= 4 * anchor.lengthSq()) {
                    anchor.copy(center)
                    eye.copy(center).applyMatrix4(inverse)
                    eye.y = 0
                    eye.normalize()
                }
            }
            const { x: c, z: s } = eye
            view.setPosition(0, 0, 0)
            uniforms.radial.value.set(c, 0, s).applyMatrix4(view)
            uniforms.tangent.value.set(-s, 0, c).applyMatrix4(view)
            renderer.getDrawingBufferSize(uniforms.resolution.value)
        }
        return beforeRender
    }, [uniforms, focusedBody])

    return (
        <mesh
            position={[-semiMajorAxis * eccentricity, 0, 0]}
            scale={[semiMajorAxis, 1, semiMinorAxis]}
            onBeforeRender={prepare}
            frustumCulled={false}
            raycast={() => {}}
        >
            <planeGeometry args={[1, 1, 1024, 1]} />
            <shaderMaterial
                uniforms={uniforms}
                vertexShader={orbitVertexShader}
                fragmentShader={orbitFragmentShader}
                side={DoubleSide}
                forceSinglePass
                transparent
                depthWrite={false}
            />
        </mesh>
    )
}
