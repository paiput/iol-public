#import <AppKit/AppKit.h>
#import <Metal/Metal.h>
#import <QuartzCore/QuartzCore.h>
#import <simd/simd.h>

// Transparent GPU surfaces share the GPUI window, without capturing pointer events.
@interface PetMetalEffect : NSObject
@property(nonatomic, readonly) CAMetalLayer *surface;
- (instancetype)initWithSource:(const char *)source name:(NSString *)name;
- (void)resize:(CGRect)frame scale:(CGFloat)scale;
- (void)draw:(const void *)uniforms length:(NSUInteger)length;
@end
