#import "metal_effect.h"

static PetMetalEffect *voice;
typedef struct {
    simd_float2 size;
    float seconds;
    float energy;
    float dark;
} VoiceUniforms;

bool pet_strands_init(const char *source) {
    voice = [[PetMetalEffect alloc] initWithSource:source name:@"voice"];
    voice.surface.zPosition = 2;
    return voice != nil;
}

void pet_strands_hide(void) {
    if (!voice.surface.superlayer) return;
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [voice.surface removeFromSuperlayer];
    [CATransaction commit];
}

void pet_strands_draw(void *view, float x, float y, float width, float height, float seconds,
                      float energy, bool dark) {
    CAMetalLayer *surface = voice.surface;
    NSView *canvas = (__bridge NSView *)view;
    if (!surface || !canvas.layer || width <= 0 || height <= 0) return;
    CGFloat scale = canvas.window.backingScaleFactor;
    CGRect frame = CGRectMake(x, canvas.isFlipped ? y : NSHeight(canvas.bounds) - y - height, width, height);
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    if (surface.superlayer != canvas.layer) [canvas.layer addSublayer:surface];
    [voice resize:frame scale:scale];
    [CATransaction commit];
    CGSize size = surface.drawableSize;
    VoiceUniforms uniforms = {{size.width, size.height}, seconds, energy, dark ? 1.f : 0.f};
    [voice draw:&uniforms length:sizeof(uniforms)];
}
