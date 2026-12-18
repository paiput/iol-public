#include <metal_stdlib>
using namespace metal;

// Coordinates are in screen points with the origin at the top left.
struct HandUniforms {
    float2 joints[21];
    float2 trail[7];
    float2 lower;
    float2 upper;
    float scale;
    float progress;
    float direction;
    uint samples;
};

vertex float4 hand_vertex(uint i [[vertex_id]]) {
    float2 p = float2((i << 1) & 2, i & 2);
    return float4(p * 2.0 - 1.0, 0.0, 1.0);
}

float segmentFraction(float2 p, float2 a, float2 b) {
    float2 v = b - a;
    return saturate(dot(p - a, v) / max(dot(v, v), 0.001));
}

float edge(float d, float width, float feather) {
    return 1.0 - smoothstep(width - feather, width + feather, d);
}

// The transparent Metal layer expects premultiplied color.
float4 over(float4 base, float3 color, float opacity) {
    return mix(base, float4(color, 1.0), opacity);
}

float trailCoverage(float2 p, constant HandUniforms &h, float feather) {
    const uint maxSegments = 6;
    float coverage = 0.0;
    for (uint i = 1; i < h.samples && i <= maxSegments; ++i) {
        float2 a = h.trail[i - 1], b = h.trail[i];
        float t = segmentFraction(p, a, b);
        float strength = 1.0 - smoothstep(0.0, float(maxSegments), float(i - 1) + t);
        float d = distance(p, mix(a, b, t));
        coverage = max(coverage, strength * edge(d, 0.35 + 0.6 * strength, feather));
    }
    return coverage;
}

float progressDistance(float2 offset, float radius, float progress) {
    const float turn = 6.2831853;
    float angle = atan2(offset.x, -offset.y);
    if (angle < 0.0) angle += turn;
    float sweep = saturate(progress) * turn;
    if (angle <= sweep) return abs(length(offset) - radius);
    float2 start = float2(0.0, -radius);
    float2 end = radius * float2(sin(sweep), -cos(sweep));
    return min(distance(offset, start), distance(offset, end));
}

fragment float4 hand_fragment(float4 position [[position]], constant HandUniforms &h [[buffer(0)]]) {
    float2 p = position.xy / h.scale;
    const float trailLimit = 34.0;
    if (any(p < h.lower - trailLimit) || any(p > h.upper + trailLimit)) return float4(0.0);
    const float3 night = float3(7, 5, 66) / 255.0;
    const float3 lavender = float3(150, 150, 255) / 255.0;
    const float3 ivory = float3(244, 244, 255) / 255.0;
    const float3 mint = float3(0, 255, 179) / 255.0;
    const float3 peach = float3(255, 175, 92) / 255.0;
    float feather = 0.65 / h.scale;
    bool pinching = h.samples > 0;
    bool deciding = h.progress > 0.0 && h.joints[4].x >= 0.0;

    // Trace individual fingers, leaving the palm clear.
    float bone = 1e3, joint = 1e3, tip = 1e3;
    for (int i = 1; i < 21; ++i) {
        float2 point = h.joints[i];
        if (point.x < 0) continue;
        float d = distance(p, point);
        if (i == 4 || i == 8) tip = min(tip, d);
        else joint = min(joint, d);
        if (i % 4 == 1) continue;
        float2 parent = h.joints[i - 1];
        if (parent.x < 0) continue;
        float t = segmentFraction(p, point, parent);
        bone = min(bone, distance(p, mix(point, parent, t)));
    }
    float outline = max(edge(bone, 0.8, feather), edge(joint, 1.45, feather));
    float4 overlay = over(float4(0.0), night, 0.18 * outline);
    overlay = over(overlay, lavender, 0.44 * edge(bone, 0.42, feather));
    overlay = over(overlay, ivory, 0.64 * edge(joint, 1.08, feather));

    if (!pinching && !deciding) {
        overlay = over(overlay, night, 0.68 * edge(tip, 3.15, feather));
        return over(overlay, mint, 0.95 * edge(tip, 2.35, feather));
    }

    float3 accent = h.direction < 0 ? peach : mint;
    float2 center = pinching ? h.trail[0] : h.joints[4];
    float2 offset = p - center;
    float radial = length(offset);
    float radius = pinching ? 9.0 : 12.0;
    overlay *= smoothstep(radius, radius + 3.0, radial);

    // Small tracking fluctuations stay inside the ring. Reduced motion supplies one sample.
    if (h.samples > 1 && radial > radius && radial < trailLimit) {
        float fade = 1.0 - smoothstep(18.0, trailLimit, radial);
        overlay = over(overlay, accent, 0.58 * fade * trailCoverage(p, h, feather));
    }

    float ring = abs(radial - radius);
    if (pinching) overlay = over(overlay, accent, 0.16 * (1.0 - smoothstep(0.0, 5.0, ring)));
    float width = pinching ? 0.8 : 1.0;
    float outlineWidth = width + 0.7;
    if (ring > outlineWidth + feather) return overlay;
    float arc = pinching ? ring : progressDistance(offset, radius, h.progress);
    overlay = over(overlay, night, 0.68 * edge(ring, outlineWidth, feather));
    if (!pinching) overlay = over(overlay, ivory, 0.32 * edge(ring, width, feather));
    return over(overlay, accent, 0.97 * edge(arc, width, feather));
}
