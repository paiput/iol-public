#include <metal_stdlib>
using namespace metal;

struct VoiceUniforms {
    float2 size;
    float seconds;
    float energy;
    float dark;
};

vertex float4 voice_vertex(uint i [[vertex_id]]) {
    float2 p = float2((i << 1) & 2, i & 2);
    return float4(p * 2.0 - 1.0, 0.0, 1.0);
}

float gaussian(float d) { return exp2(-1.4427 * d * d); }

// The sheet folds into a narrow, bright filament when seen edge-on.
float3 membrane(float y, float span, float softness, float3 inner, float3 outer) {
    float signedY = copysign(1.0f, span) * y;
    float width = max(abs(span), 0.008f);
    float u = saturate(signedY / width);
    float blur = softness + 0.055 * (1.0 - smoothstep(0.0, 0.18, width));
    float inside = smoothstep(-blur, blur, signedY) * (1.0 - smoothstep(width - blur, width + blur, signedY));
    float ridge = gaussian((signedY - width * 0.91) / (blur * 1.3));
    float fold = gaussian((signedY - width * 0.48) / (blur * 0.95));
    float3 pigment = mix(inner, outer, smoothstep(0.05, 0.94, u));
    float3 body = pigment * (0.38 * inside + 0.72 * ridge + 0.39 * fold)
        + outer * 0.21 * gaussian((signedY - width * 0.74) / (blur * 2.8));
    // At the turn, both sides of the fold must have the same color and profile.
    return mix(inner * 0.68 * gaussian(y / blur), body, smoothstep(0.0, 0.14, abs(span)));
}

fragment float4 voice_fragment(float4 position [[position]], constant VoiceUniforms &v [[buffer(0)]]) {
    float2 uv = 2.0 * position.xy / v.size - 1.0;
    float x = uv.x;
    float t = v.seconds;
    float volume = saturate(v.energy);
    float envelope = 1.0 - smoothstep(0.52, 1.0, abs(x));
    float lift = 0.025 + 0.975 * pow(volume, 0.70);
    float knot = 0.26 * sin(t * 1.55) + 0.08 * sin(3.4 * t);
    float phase = (x - knot) * 4.6 + 0.45 * sin(2.0 * t + x * 3.0);
    float spine = 0.21 * sin(phase) + 0.09 * sin(x * 8.7 - 2.2 * t);
    float y = uv.y - lift * spine * envelope;
    float edge = max(2.0 / v.size.y, 0.047) + 0.039 * volume;
    float fade = envelope * lift;
    float violetSpan = -fade * (0.04 + 0.71 * gaussian((x + 0.19 - knot) / 0.32));
    float mintSpan = fade * (0.30 + 0.42 * gaussian((x - knot) / 0.52)) * tanh(-1.45 * sin(phase - 0.44 + 0.54 * sin(2.5 * t)));
    const float3 electricViolet = float3(35, 9, 214) / 255.0;
    const float3 mediumViolet = float3(93, 81, 252) / 255.0;
    const float3 lavender = float3(150, 150, 255) / 255.0;
    const float3 mint = float3(0, 255, 179) / 255.0;
    const float3 bone = float3(244, 244, 255) / 255.0;
    float3 violet = membrane(y, violetSpan, edge, lavender, mix(electricViolet, mediumViolet, 0.55 * v.dark));
    float3 accent = membrane(y, mintSpan, edge, mediumViolet, mint);
    float core = gaussian(y / (0.039 + 0.015 * volume));
    float flare = gaussian((x - knot) / 0.22) * gaussian(y / (0.09 + 0.1 * volume));
    float3 color = violet + accent + bone * (core * 0.67 + flare * (0.44 + volume));
    float intensity = max(max(color.r, color.g), color.b);
    float opacity = saturate(intensity * 1.35);
    float3 luminous = 1.0 - exp(-color * 1.7);
    float3 hue = color / max(intensity, 0.001);
    float3 ink = mix(electricViolet, pow(hue, float3(1.7)), 0.78);
    float highlight = smoothstep(0.45, 1.2, min(min(color.r, color.g), color.b));
    float3 rgb = mix(mix(ink, luminous, v.dark), bone, highlight);
    float alpha = mix(opacity * 0.90, opacity, v.dark) * envelope * (1.0 - smoothstep(0.86, 1.0, abs(uv.y)));
    // Leave a quiet, narrow trace between words instead of animating at full brightness.
    float speech = smoothstep(0.0, 0.14, volume);
    float trace = gaussian(uv.y / max(2.4 / v.size.y, 0.034)) * envelope * 0.62;
    float3 quiet = mix(mediumViolet, lavender, v.dark);
    return mix(float4(quiet * trace, trace), float4(rgb * alpha, alpha), speech);
}
