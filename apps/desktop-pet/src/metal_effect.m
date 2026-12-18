#import "metal_effect.h"

@implementation PetMetalEffect {
    id<MTLRenderPipelineState> pipeline;
    id<MTLCommandQueue> commands;
}

- (instancetype)initWithSource:(const char *)source name:(NSString *)name {
    self = [super init];
    if (!self) return nil;
    id<MTLDevice> device = MTLCreateSystemDefaultDevice();
    NSError *error = nil;
    id<MTLLibrary> library = [device newLibraryWithSource:[NSString stringWithUTF8String:source]
                                                  options:nil error:&error];
    if (!library) {
        NSLog(@"%@ Metal shader unavailable: %@", name, error);
        return nil;
    }
    MTLRenderPipelineDescriptor *descriptor = [MTLRenderPipelineDescriptor new];
    descriptor.vertexFunction = [library newFunctionWithName:[name stringByAppendingString:@"_vertex"]];
    descriptor.fragmentFunction = [library newFunctionWithName:[name stringByAppendingString:@"_fragment"]];
    descriptor.colorAttachments[0].pixelFormat = MTLPixelFormatBGRA8Unorm;
    pipeline = [device newRenderPipelineStateWithDescriptor:descriptor error:&error];
    commands = [device newCommandQueue];
    if (!pipeline || !commands) {
        NSLog(@"%@ Metal pipeline unavailable: %@", name, error);
        return nil;
    }
    _surface = [CAMetalLayer layer];
    _surface.device = device;
    _surface.opaque = NO;
    _surface.pixelFormat = MTLPixelFormatBGRA8Unorm;
    _surface.framebufferOnly = YES;
    NSLog(@"%@ Metal device: %@", name, device.name);
    return self;
}

- (void)resize:(CGRect)frame scale:(CGFloat)scale {
    CGSize size = CGSizeMake(round(frame.size.width * scale), round(frame.size.height * scale));
    if (!CGRectEqualToRect(_surface.frame, frame)) _surface.frame = frame;
    if (_surface.contentsScale != scale) _surface.contentsScale = scale;
    if (!CGSizeEqualToSize(_surface.drawableSize, size)) _surface.drawableSize = size;
}

- (void)draw:(const void *)uniforms length:(NSUInteger)length {
    id<CAMetalDrawable> drawable = [_surface nextDrawable];
    if (!drawable) return;
    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture = drawable.texture;
    pass.colorAttachments[0].loadAction = MTLLoadActionDontCare;
    pass.colorAttachments[0].storeAction = MTLStoreActionStore;
    id<MTLCommandBuffer> buffer = [commands commandBuffer];
    id<MTLRenderCommandEncoder> encoder = [buffer renderCommandEncoderWithDescriptor:pass];
    [encoder setRenderPipelineState:pipeline];
    [encoder setFragmentBytes:uniforms length:length atIndex:0];
    [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
    [encoder endEncoding];
    [buffer presentDrawable:drawable];
    [buffer commit];
}
@end
