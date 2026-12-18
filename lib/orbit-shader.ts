// The mesh only bounds the fragments to shade. Evaluate the ellipse in both
// stages, relative to the point nearest the camera in unit-circle coordinates.
// cos(t) - 1 loses the curvature at small angles, so use -2 sin²(t/2).
const ellipse = `
uniform vec3 anchor;
uniform vec3 radial;
uniform vec3 tangent;
uniform vec2 resolution;

vec3 orbitPoint(float t) {
    float h = sin(0.5 * t);
    return anchor + sin(t) * tangent - (2.0 * h * h) * radial;
}

vec3 orbitDerivative(float t) {
    return cos(t) * tangent - sin(t) * radial;
}

vec2 pixelScale() {
    return 0.5 * resolution * vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
}

vec2 projectedTangent(vec3 p, vec3 d) {
    return pixelScale() * (d.xy * -p.z + p.xy * d.z);
}

varying float angle;
`

export const orbitVertexShader = ellipse + `
void main() {
    // Concentrate the coverage strip near the camera for close-up views.
    float u = position.x * 2.0;
    angle = 3.14159265359 * u * abs(u);
    vec3 p = orbitPoint(angle);
    vec3 d = orbitDerivative(angle);
    vec2 velocity = projectedTangent(p, d);
    vec2 normal = vec2(-velocity.y, velocity.x) / max(length(velocity), 1e-12);
    gl_Position = projectionMatrix * vec4(p, 1.0);
    gl_Position.xy += position.y * 8.0 * normal * gl_Position.w / resolution;
}
`

export const orbitFragmentShader = `
uniform mat4 projectionMatrix;
uniform vec3 lineColor;
uniform float alpha;
` + ellipse + `
void main() {
    vec2 pixel = gl_FragCoord.xy - 0.5 * resolution;
    // Interpolation supplies only an initial guess. Project the pixel onto
    // the tangent, then evaluate the actual ellipse at the refined angle.
    vec3 p = orbitPoint(angle);
    if (p.z >= 0.0) discard;
    vec2 delta = pixel - pixelScale() * p.xy / -p.z;
    vec2 velocity = projectedTangent(p, orbitDerivative(angle)) / (p.z * p.z);
    float t = angle + dot(delta, velocity) / max(dot(velocity, velocity), 1e-12);
    p = orbitPoint(t);
    if (p.z >= 0.0) discard;
    float distancePx = length(pixel - pixelScale() * p.xy / -p.z);
    float coverage = max(0.0, 1.0 - distancePx);
    if (coverage <= 0.0) discard;
    vec4 clip = projectionMatrix * vec4(p, 1.0);
    gl_FragDepth = 0.5 * (clip.z / clip.w + 1.0);
    gl_FragColor = vec4(lineColor, alpha * coverage);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`
