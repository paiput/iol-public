#import "voice.h"
#import "metal_effect.h"
#import <AppKit/AppKit.h>
#import <AVFoundation/AVFoundation.h>
#import <CoreText/SFNTLayoutTypes.h>
#import <JavaScriptCore/JavaScriptCore.h>
#import <Metal/Metal.h>
#import <QuartzCore/QuartzCore.h>
#import <Vision/Vision.h>

@interface PetCamera : NSObject <AVCaptureVideoDataOutputSampleBufferDelegate>
@property(nonatomic) AVCaptureSession *session;
@property(nonatomic) AVCaptureVideoDataOutput *output;
@property(nonatomic) VNDetectHumanHandPoseRequest *detector;
@property(nonatomic) dispatch_queue_t queue;
@property(nonatomic) dispatch_semaphore_t frameSlot;
@property(atomic) BOOL stopped;
- (void)prepare;
- (void)start;
- (void)stop;
@end

// Leave empty parts of the view draggable by GPUI while keeping native controls interactive.
@interface PetCameraView : NSView
@end
@implementation PetCameraView
- (NSView *)hitTest:(NSPoint)point {
    NSView *hit = [super hitTest:point];
    return [hit isKindOfClass:NSButton.class] ? hit : nil;
}
@end

// Mirrors the Metal constant buffer in hand.metal.
typedef struct {
    simd_float2 joints[21], trail[7];
    simd_float2 lower, upper;
    float scale, progress, direction;
    uint32_t samples;
} HandUniforms;

@interface PetSimulation : NSObject {
    HandUniforms _trace;
}
@property(nonatomic) CAGradientLayer *shade;
@property(nonatomic) NSTextField *title;
@property(nonatomic) NSTextField *reference;
@property(nonatomic) NSTextField *equivalent;
@property(nonatomic) NSDecimalNumber *rate;
@property(nonatomic) NSNumberFormatter *money;
@property(nonatomic) NSButton *step;
@property(nonatomic) NSNumberFormatter *fractions;
@property(nonatomic) NSButton *cancel;
@property(nonatomic) NSString *symbol;
@property(nonatomic) NSString *market;
@property(nonatomic) NSString *currency;
@property(nonatomic) NSNumberFormatter *units;
@property(nonatomic) unsigned displayedQuantity;
@property(nonatomic) JSValue *update;
@property(nonatomic) NSTextField *quantity;
@property(nonatomic) NSTextField *total;
@property(nonatomic) NSTextField *cameraStatus;
@property(nonatomic) NSButton *accept;
@property(nonatomic) NSButton *edit;
@property(nonatomic) NSArray<NSButton *> *adjust;
@property(nonatomic) NSView *preview;
@property(nonatomic) AVCaptureVideoPreviewLayer *video;
@property(nonatomic) PetMetalEffect *tracking;
@property(nonatomic) NSTimeInterval lastFrame;
@property(nonatomic) PetCamera *camera;
@property(nonatomic) NSTimeInterval lastAction;
@property(nonatomic) BOOL awaitingPermission;
@property(nonatomic) BOOL reviewing;
@property(nonatomic) BOOL confirmed;
@property(nonatomic) unsigned alertRevision;
@property(nonatomic) BOOL thumbPending;
@property(nonatomic) BOOL reduced;
- (void)close;
- (void)mount:(NSView *)canvas frame:(NSRect)frame;
- (void)showPrice:(NSString *)price buy:(BOOL)buy;
- (void)attachPreview;
- (void)useButtons:(NSString *)reason;
- (void)apply:(NSString *)action hands:(NSArray *)hands time:(NSTimeInterval)time;
@end

static PetSimulation *simulation;
static const unsigned quantityScale = 1000000;

static NSColor *brand(unsigned rgb) {
    return [NSColor colorWithSRGBRed:((rgb >> 16) & 255) / 255.0 green:((rgb >> 8) & 255) / 255.0
                               blue:(rgb & 255) / 255.0 alpha:1];
}

static NSFont *barlow(CGFloat size, BOOL semibold) {
    return [NSFont fontWithName:semibold ? @"Barlow-SemiBold" : @"Barlow-Regular" size:size]
        ?: [NSFont systemFontOfSize:size weight:semibold ? NSFontWeightSemibold : NSFontWeightRegular];
}

static NSFont *numberFont(CGFloat size) {
    NSFontDescriptor *descriptor = [barlow(size, YES).fontDescriptor
        fontDescriptorByAddingAttributes:@{NSFontFeatureSettingsAttribute: @[
            @{NSFontFeatureTypeIdentifierKey: @(kNumberSpacingType),
              NSFontFeatureSelectorIdentifierKey: @(kMonospacedNumbersSelector)}]}];
    return [NSFont fontWithDescriptor:descriptor size:size]
        ?: [NSFont monospacedDigitSystemFontOfSize:size weight:NSFontWeightSemibold];
}

static NSTextField *label(NSView *parent, NSString *text, NSRect frame, NSFont *font, NSColor *color) {
    NSTextField *field = [NSTextField labelWithString:text];
    field.frame = frame;
    field.font = font;
    field.textColor = color;
    field.alignment = NSTextAlignmentCenter;
    [parent addSubview:field];
    return field;
}

static void roundView(NSView *view, NSColor *color, CGFloat radius) {
    view.wantsLayer = YES;
    view.layer.cornerRadius = radius;
    view.layer.masksToBounds = YES;
    view.layer.backgroundColor = color.CGColor;
}

@implementation PetSimulation
// NSNumberFormatter can lose the last cent of a 16-digit decimal. Only group whole units.
- (NSString *)amount:(unsigned long long)whole fraction:(NSString *)fraction {
    NSString *digits = [fraction stringByPaddingToLength:MAX(2, fraction.length) withString:@"0" startingAtIndex:0];
    return [NSString stringWithFormat:@"%@ %@%@%@", self.currency, [self.units stringFromNumber:@(whole)],
                                      self.units.decimalSeparator, digits];
}

- (NSButton *)button:(NSString *)title action:(NSString *)action width:(CGFloat)width {
    NSButton *button = [NSButton buttonWithTitle:title target:self action:@selector(perform:)];
    button.frame = NSMakeRect(0, 0, width, 34);
    button.identifier = action;
    button.font = barlow(15, YES);
    button.bordered = NO;
    BOOL primary = [action isEqualToString:@"accept"];
    button.contentTintColor = primary ? brand(0x070542) : NSColor.whiteColor;
    roundView(button, primary ? brand(0x00FFB3) : [NSColor.whiteColor colorWithAlphaComponent:0.14], 7);
    [self.preview addSubview:button];
    return button;
}

- (void)addSummary:(NSString *)price buy:(BOOL)buy {
    NSView *body = self.preview;
    NSColor *white = NSColor.whiteColor;
    NSColor *bone = brand(0xF4F4FF);
    NSString *title = [NSString stringWithFormat:@"%@ %@ · %@", buy ? @"Comprar" : @"Vender", self.symbol, self.market];
    self.title = label(body, title, NSZeroRect, barlow(17, YES), white);
    self.title.alignment = NSTextAlignmentLeft;
    self.quantity = label(body, @"", NSZeroRect, numberFont(24), white);
    self.quantity.accessibilityLabel = @"Cantidad";
    self.total = label(body, @"", NSZeroRect, numberFont(21), white);
    self.total.alignment = NSTextAlignmentRight;
    self.total.accessibilityLabel = @"Total sin comisiones";
    self.units = [NSNumberFormatter new];
    self.units.locale = [NSLocale localeWithLocaleIdentifier:@"es_AR"];
    self.units.numberStyle = NSNumberFormatterDecimalStyle;
    NSArray<NSString *> *parts = [price componentsSeparatedByString:@"."];
    NSString *unit = [self amount:parts.firstObject.longLongValue fraction:parts.count > 1 ? parts[1] : @""];
    self.reference = label(body, [unit stringByAppendingString:@" c/u"], NSZeroRect, barlow(13, NO), bone);
    self.reference.alignment = NSTextAlignmentRight;
    self.equivalent = label(body, @"", NSZeroRect, barlow(13, NO), bone);
    self.equivalent.alignment = NSTextAlignmentRight;
    self.money = [self.units copy];
    self.money.minimumFractionDigits = 2;
    self.money.maximumFractionDigits = 2;
    self.money.roundingMode = NSNumberFormatterRoundHalfUp;
    self.fractions = [self.units copy];
    self.fractions.maximumFractionDigits = 6;
    self.step = [self button:@"" action:@"cycleStep" width:148];
    self.step.font = barlow(13, YES);
    self.step.contentTintColor = brand(0x00FFB3);
    self.step.layer.backgroundColor = NSColor.clearColor.CGColor;
    self.step.toolTip = @"Cambiar cuánto suma o resta cada paso";
}

- (NSString *)formatQuantity:(NSInteger)value {
    NSDecimalNumber *number = [NSDecimalNumber decimalNumberWithMantissa:labs(value)
                                                               exponent:-6
                                                             isNegative:value < 0];
    return [self.fractions stringFromNumber:number];
}

- (void)fitQuantity {
    if (!NSWidth(self.quantity.frame)) return;
    for (int size = 22; size >= 11; size--) {
        self.quantity.font = numberFont(size);
        if (self.quantity.intrinsicContentSize.width <= NSWidth(self.quantity.frame)) break;
    }
}

- (void)fitTotal {
    if (!NSWidth(self.total.frame)) return;
    for (int size = 21; size >= 12; size--) {
        self.total.font = numberFont(size);
        if (self.total.intrinsicContentSize.width <= NSWidth(self.total.frame)) break;
    }
}

- (void)layoutCamera {
    // Keep the full image between the summary and actions even on a wide, short panel.
    CGRect frame = self.alertRevision ? self.preview.bounds : CGRectInset(self.preview.bounds, 0, 96);
    self.video.frame = frame;
    [self.tracking resize:frame scale:self.preview.window.backingScaleFactor];
    self.tracking.surface.hidden = YES;
    _trace.samples = 0;
}

- (void)arrange {
    CGFloat w = NSWidth(self.preview.bounds), h = NSHeight(self.preview.bounds);
    if (self.alertRevision) {
        if (self.video) [self layoutCamera];
        self.cameraStatus.frame = NSMakeRect(0, self.video ? 0 : (h - 18) / 2, w, 18);
        return;
    }
    self.shade.frame = self.preview.bounds;
    self.shade.locations = @[@0, @(78/h), @(132/h), @(1-132/h), @(1-76/h), @1];
    if (self.video) [self layoutCamera];
    CGFloat referenceWidth = MIN(w / 2, ceil(self.reference.intrinsicContentSize.width) + 4);
    self.reference.frame = NSMakeRect(w-16-referenceWidth, h-33, referenceWidth, 20);
    self.title.frame = NSMakeRect(16, h-35, w-40-referenceWidth, 23);
    for (int size = 17; size >= 12; size--) {
        self.title.font = barlow(size, YES);
        if (self.title.intrinsicContentSize.width <= NSWidth(self.title.frame)) break;
    }
    self.quantity.frame = NSMakeRect(49, h-73, 92, 29);
    [self fitQuantity];
    self.step.frame = NSMakeRect(16, h-96, 132, 24);
    self.adjust[0].frame = NSMakeRect(16, h-72, 32, 32);
    self.adjust[1].frame = NSMakeRect(142, h-72, 32, 32);
    self.total.frame = NSMakeRect(178, h-74, w-194, 30);
    [self fitTotal];
    self.equivalent.frame = NSMakeRect(148, h-95, w-164, 19);
    CGFloat statusY = self.camera || self.awaitingPermission ? 62 : round(h / 2) - 12;
    self.cameraStatus.frame = NSMakeRect(8, statusY, w-16, 24);
    self.cancel.frame = NSMakeRect(16, 14, 86, 34);
    self.edit.frame = NSMakeRect(108, 14, 74, 34);
    self.accept.frame = NSMakeRect(w-132, 14, 116, 34);
}

- (void)showPrice:(NSString *)price buy:(BOOL)buy {
    self.preview = [[PetCameraView alloc] initWithFrame:NSZeroRect];
    roundView(self.preview, brand(0x0D0B2D), 12);
    self.shade = [CAGradientLayer layer];
    NSColor *shadow = brand(0x070622);
    self.shade.colors = @[(id)[shadow colorWithAlphaComponent:0.97].CGColor,
                          (id)[shadow colorWithAlphaComponent:0.82].CGColor,
                          (id)[shadow colorWithAlphaComponent:0].CGColor,
                          (id)[shadow colorWithAlphaComponent:0].CGColor,
                          (id)[shadow colorWithAlphaComponent:0.79].CGColor,
                          (id)[shadow colorWithAlphaComponent:0.97].CGColor];
    [self.preview.layer addSublayer:self.shade];
    [self addSummary:price buy:buy];
    self.cameraStatus = label(self.preview, @"", NSZeroRect, barlow(16, YES), NSColor.whiteColor);
    self.adjust = @[[self button:@"−" action:@"decrease" width:34],
                    [self button:@"+" action:@"increase" width:34]];

    self.edit = [self button:@"Editar" action:@"edit" width:74];
    self.cancel = [self button:@"Cancelar" action:@"cancel" width:86];
    self.cancel.keyEquivalent = @"\e";
    self.accept = [self button:@"Revisar" action:@"accept" width:116];
    self.awaitingPermission = YES;
    [self apply:@"initial" hands:@[] time:0];
}

- (void)mount:(NSView *)canvas frame:(NSRect)frame {
    NSView *host = canvas.superview;
    if (!host || !canvas.window) {
        [self close];
        return;
    }
    BOOL entering = !self.preview.superview;
    if (!entering && NSEqualRects(frame, self.preview.frame)) return;
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    self.preview.frame = frame;
    if (entering) {
        self.preview.autoresizingMask = host.isFlipped ? NSViewMaxYMargin : NSViewMinYMargin;
        [host addSubview:self.preview positioned:NSWindowAbove relativeTo:canvas];
    }
    [self arrange];
    [CATransaction commit];
    if (!entering) return;
    if (!self.reduced) {
        CABasicAnimation *fade = [CABasicAnimation animationWithKeyPath:@"opacity"];
        fade.fromValue = @0;
        fade.duration = 0.18;
        fade.timingFunction = [CAMediaTimingFunction functionWithControlPoints:0 :0 :0.2 :1];
        [self.preview.layer addAnimation:fade forKey:@"camera-in"];
    }
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    [center addObserver:self selector:@selector(windowDidResignKey:) name:NSWindowDidResignKeyNotification object:canvas.window];
    [center addObserver:self selector:@selector(windowDidResignKey:) name:NSApplicationWillResignActiveNotification object:NSApp];
    [center addObserver:self selector:@selector(windowWillClose:) name:NSWindowWillCloseNotification object:canvas.window];
    // A GPUI popup is nonactivating. Its window can be key while another app
    // still owns the menu bar. Acquire focus after the current click finishes.
    dispatch_async(dispatch_get_main_queue(), ^{
        if (simulation != self) return;
        [self.preview.window makeKeyAndOrderFront:nil];
        if (self.alertRevision && !self.preview.window.isKeyWindow) [self useButtons:@"Sin foco"];
        else if (self.tracking) [self requestCamera];
        else [self useButtons:@"Metal no está disponible para los gestos."];
    });
}

- (void)trackAlertThumb:(NSArray *)hands time:(NSTimeInterval)time {
    if (!self.video || self.thumbPending) return;
    JSValue *result = [self.update callWithArguments:@[hands, @(time * 1000), @(self.alertRevision)]];
    if (!result || result.isUndefined || self.update.context.exception) {
        [self useButtons:@"Sin gestos"];
        return;
    }
    NSInteger index = result[@"handIndex"].toInt32;
    NSArray *hand = index >= 0 && index < (NSInteger)hands.count ? hands[index] : nil;
    [self drawHand:hand result:result time:time];
    self.thumbPending = hand && result[@"accepted"].toBool;
}

- (void)perform:(NSButton *)button {
    self.lastAction = NSProcessInfo.processInfo.systemUptime;
    [self apply:button.identifier hands:@[] time:0];
}

- (void)apply:(NSString *)action hands:(NSArray *)hands time:(NSTimeInterval)time {
    if (simulation != self) return;
    if (self.alertRevision) {
        [self trackAlertThumb:hands time:time];
        return;
    }
    JSValue *result = [self.update callWithArguments:@[action, hands, @(time * 1000)]];
    if (!result || result.isUndefined || self.update.context.exception) {
        pet_emit(PetError, @"No pude calcular el total.", 0);
        [self close];
        return;
    }
    NSString *stage = result[@"stage"].toString;
    unsigned quantity = result[@"quantity"].toUInt32;
    if ([stage isEqualToString:@"cancelled"]) {
        [self close];
        return;
    }
    if ([stage isEqualToString:@"confirmed"]) {
        self.confirmed = YES;
        pet_emit(PetGesture, self.symbol, quantity);
        [self close];
        return;
    }
    if (quantity != self.displayedQuantity) {
        self.displayedQuantity = quantity;
        self.quantity.stringValue = [self formatQuantity:quantity];
        [self fitQuantity];
        unsigned long long minor = result[@"total"].toNumber.unsignedLongLongValue;
        self.total.stringValue = [self amount:minor / 100 fraction:[NSString stringWithFormat:@"%02llu", minor % 100]];
        [self fitTotal];
        if (self.rate) {
            NSDecimalNumber *value = [NSDecimalNumber decimalNumberWithMantissa:minor exponent:-2 isNegative:NO];
            BOOL dollars = [self.currency isEqualToString:@"USD"];
            NSDecimalNumber *estimate = dollars ? [value decimalNumberByMultiplyingBy:self.rate]
                                                : [value decimalNumberByDividingBy:self.rate];
            NSString *amount = [estimate compare:[NSDecimalNumber decimalNumberWithString:@"0.005"]] == NSOrderedAscending
                ? @"< 0,01" : [self.money stringFromNumber:estimate];
            self.equivalent.stringValue = [NSString stringWithFormat:@"≈ %@ %@ · MEP", dollars ? @"ARS" : @"USD", amount];
        } else {
            self.equivalent.stringValue = @"Sin MEP actualizado";
        }
        self.adjust[0].enabled = quantity > result[@"minimum"].toUInt32;
        self.adjust[1].enabled = quantity < result[@"maximum"].toUInt32;
    }
    if (![action isEqualToString:@"frame"]) {
        NSString *step = [self formatQuantity:result[@"step"].toUInt32];
        self.step.title = [NSString stringWithFormat:@"Paso  %@  ↻", step];
        self.step.accessibilityLabel = [NSString stringWithFormat:@"Cambiar paso de %@", step];
        self.adjust[0].accessibilityLabel = [@"Restar " stringByAppendingString:step];
        self.adjust[1].accessibilityLabel = [@"Sumar " stringByAppendingString:step];
    }
    BOOL review = [stage isEqualToString:@"review"];
    if (review != self.reviewing || [action isEqualToString:@"initial"]) {
        self.reviewing = review;
        self.accept.title = review ? @"Ver resultado" : @"Revisar";
        self.edit.hidden = !review;
        self.step.hidden = review;
        for (NSButton *button in self.adjust) button.hidden = review;
    }
    if (!self.video) return;
    NSInteger index = result[@"handIndex"].toInt32;
    NSArray *hand = index >= 0 && index < (NSInteger)hands.count ? hands[index] : nil;
    [self drawHand:hand result:result time:time];
}

- (void)requestCamera {
    if (![NSBundle.mainBundle objectForInfoDictionaryKey:@"NSCameraUsageDescription"]) {
        [self useButtons:@"Instalá la app para habilitar la cámara."];
        return;
    }
    if ([AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeVideo] == AVAuthorizationStatusAuthorized) {
        self.awaitingPermission = NO;
        self.camera = [PetCamera new];
        [self.camera prepare];
        return;
    }
    __weak PetSimulation *owner = self;
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL granted) {
        dispatch_async(dispatch_get_main_queue(), ^{
            PetSimulation *current = owner;
            if (!current || simulation != current) return;
            current.awaitingPermission = NO;
            if (!granted) {
                [current useButtons:@"Sin permiso para usar la cámara."];
                return;
            }
            if (!current.preview.window.isKeyWindow) {
                [current useButtons:@"Volvé a abrir la cámara."];
                return;
            }
            current.camera = [PetCamera new];
            [current.camera prepare];
        });
    }];
}

- (void)windowWillClose:(NSNotification *)notification {
    [self close];
}

- (void)close {
    if (simulation != self) return;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [self stopCamera];
    if (!self.alertRevision && !self.confirmed) pet_emit(PetGestureCancelled, nil, 0);
    NSView *view = self.preview;
    BOOL fade = !self.alertRevision && !self.reduced && view.window.isVisible && view.window.isKeyWindow;
    simulation = nil;
    if (!fade) {
        [view removeFromSuperview];
        return;
    }
    for (NSView *control in view.subviews) {
        if ([control isKindOfClass:NSButton.class]) ((NSButton *)control).enabled = NO;
    }
    [NSAnimationContext runAnimationGroup:^(NSAnimationContext *context) {
        context.duration = 0.12;
        context.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseIn];
        view.animator.alphaValue = 0;
    } completionHandler:^{
        [view removeFromSuperview];
    }];
}

- (void)windowDidResignKey:(NSNotification *)notification {
    // The permission sheet can take focus before capture starts.
    if (self.awaitingPermission) return;
    if (self.alertRevision) [self useButtons:@"Sin foco"];
    else [self close];
}

- (void)stopCamera {
    [self.camera stop];
    self.camera = nil;
    [self.tracking.surface removeFromSuperlayer];
    self.tracking = nil;
    [self.video removeFromSuperlayer];
    self.video = nil;
}

- (void)useButtons:(NSString *)reason {
    self.awaitingPermission = NO;
    [self stopCamera];
    [self arrange];
    if (self.alertRevision) {
        self.thumbPending = NO;
        self.cameraStatus.hidden = NO;
        self.cameraStatus.stringValue = @"Sin cámara";
        return;
    }
    self.cameraStatus.hidden = NO;
    self.cameraStatus.stringValue = reason;
    self.cameraStatus.font = barlow(14, YES);
}

- (void)attachPreview {
    if (!self.preview.window.isKeyWindow) {
        [self close];
        return;
    }
    AVCaptureVideoPreviewLayer *video = [AVCaptureVideoPreviewLayer layerWithSession:self.camera.session];
    if (!video.connection) {
        [self useButtons:@"No pude mostrar la cámara."];
        return;
    }
    // Keep the entire detector frame visible, even with a wide external camera.
    video.videoGravity = AVLayerVideoGravityResizeAspect;
    if ([video.connection isVideoRotationAngleSupported:0]) video.connection.videoRotationAngle = 0;
    if (video.connection.supportsVideoMirroring) {
        video.connection.automaticallyAdjustsVideoMirroring = NO;
        video.connection.videoMirrored = YES;
    } else {
        video.affineTransform = CGAffineTransformMakeScale(-1, 1);
    }
    [self.preview.layer insertSublayer:video atIndex:0];
    self.video = video;
    self.cameraStatus.hidden = YES;
    [self arrange];
    [self.preview.layer insertSublayer:self.tracking.surface above:video];
    [self.camera start];
}

- (void)drawHand:(NSArray *)hand result:(JSValue *)result time:(NSTimeInterval)time {
    BOOL reset = result[@"handChanged"].toBool || time - self.lastFrame > 0.3;
    self.lastFrame = time;
    if (!hand || hand.count != 21 || reset) _trace.samples = 0;
    if (hand.count != 21) {
        self.tracking.surface.hidden = YES;
        return;
    }
    CGFloat ratio = [hand[0][@"aspectRatio"] doubleValue];
    if (ratio <= 0) ratio = 4.0 / 3.0;
    // Mirror exactly once, matching the preview's aspect-fit video rectangle.
    CGRect image = AVMakeRectWithAspectRatioInsideRect(CGSizeMake(ratio, 1), self.video.bounds);
    _trace.lower = (simd_float2){NSWidth(self.video.bounds), NSHeight(self.video.bounds)};
    _trace.upper = (simd_float2){0,0};
    for (int index = 0; index < 21; index++) {
        NSDictionary *joint = hand[index];
        float x = [joint[@"x"] floatValue], y = [joint[@"y"] floatValue];
        _trace.joints[index] = (simd_float2){-1,-1};
        if ([joint[@"confidence"] floatValue] < 0.25 || x < 0 || x > 1 || y < 0 || y > 1) continue;
        simd_float2 point = {CGRectGetMaxX(image) - image.size.width * x, CGRectGetMinY(image) + image.size.height * y};
        _trace.joints[index] = point;
        _trace.lower = simd_min(_trace.lower, point);
        _trace.upper = simd_max(_trace.upper, point);
    }
    _trace.scale = self.tracking.surface.contentsScale;
    _trace.progress = [result[@"progress"] toDouble];
    _trace.direction = [result[@"gesture"].toString isEqualToString:@"cancel"] ? -1 : result[@"pinchDelta"].toInt32;
    if (result[@"pinching"].toBool && _trace.joints[4].x >= 0 && _trace.joints[8].x >= 0) {
        simd_float2 center = (_trace.joints[4] + _trace.joints[8]) * 0.5f;
        _trace.samples = self.reduced ? 1 : MIN(7, _trace.samples + 1);
        for (int i = _trace.samples - 1; i > 0; i--) _trace.trail[i] = _trace.trail[i-1];
        _trace.trail[0] = center;
    } else {
        _trace.samples = 0;
    }
    [self.tracking draw:&_trace length:sizeof(_trace)];
    if (self.tracking.surface.hidden) self.tracking.surface.hidden = NO;
}
@end

@implementation PetCamera
- (BOOL)configureDetector {
    self.detector = [VNDetectHumanHandPoseRequest new];
    self.detector.maximumHandCount = 4;
    NSDictionary *devices = [self.detector supportedComputeStageDevicesAndReturnError:nil];
    for (id device in devices[VNComputeStageMain]) {
        if (![device isKindOfClass:MLGPUComputeDevice.class]) continue;
        [self.detector setComputeDevice:device forComputeStage:VNComputeStageMain];
        if ([self.detector computeDeviceForComputeStage:VNComputeStageMain] == device) {
            NSLog(@"Hand pose GPU: %@", ((MLGPUComputeDevice *)device).metalDevice.name);
            return YES;
        }
    }
    return NO;
}

- (void)fail:(NSString *)reason {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (simulation.camera == self) [simulation useButtons:reason];
    });
}

- (void)interrupted:(NSNotification *)notification {
    [self fail:@"Se interrumpió la cámara."];
}

- (void)prepare {
    self.queue = dispatch_queue_create("ar.com.iol.pet.vision", DISPATCH_QUEUE_SERIAL);
    self.frameSlot = dispatch_semaphore_create(1);
    dispatch_async(self.queue, ^{
        if (self.stopped) return;
        if (![self configureDetector]) {
            [self fail:@"Vision no pudo usar la GPU."];
            return;
        }
        if (self.stopped) return;
        AVCaptureDevice *camera = [AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeVideo];
        AVCaptureDeviceInput *input = camera ? [AVCaptureDeviceInput deviceInputWithDevice:camera error:nil] : nil;
        self.session = [AVCaptureSession new];
        self.output = [AVCaptureVideoDataOutput new];
        self.output.alwaysDiscardsLateVideoFrames = YES;
        if (!input || ![self.session canAddInput:input]) {
            [self fail:@"No hay una cámara disponible."];
            return;
        }
        // A face-following crop moves the hand relative to the pinch anchor.
        // Opt out for this app only. macOS owns the camera's manual zoom.
        AVCaptureDevice.centerStageControlMode = AVCaptureCenterStageControlModeApp;
        AVCaptureDevice.centerStageEnabled = NO;
        [self.session addInput:input];
        if ([self.session canSetSessionPreset:AVCaptureSessionPreset1280x720]) {
            self.session.sessionPreset = AVCaptureSessionPreset1280x720;
        } else if ([self.session canSetSessionPreset:AVCaptureSessionPreset640x480]) {
            self.session.sessionPreset = AVCaptureSessionPreset640x480;
        }
        if (![self.session canAddOutput:self.output]) {
            [self fail:@"No pude conectar la cámara."];
            return;
        }
        [self.session addOutput:self.output];
        AVCaptureConnection *connection = [self.output connectionWithMediaType:AVMediaTypeVideo];
        if (!connection) {
            [self fail:@"No pude recibir video de la cámara."];
            return;
        }
        if ([connection isVideoRotationAngleSupported:0]) connection.videoRotationAngle = 0;
        if (connection.supportsVideoMirroring) {
            connection.automaticallyAdjustsVideoMirroring = NO;
            connection.videoMirrored = NO;
        }
        [self.output setSampleBufferDelegate:self queue:self.queue];
        dispatch_async(dispatch_get_main_queue(), ^{
            if (simulation.camera == self) [simulation attachPreview];
        });
    });
}

- (void)start {
    for (NSNotificationName name in @[AVCaptureSessionRuntimeErrorNotification, AVCaptureSessionWasInterruptedNotification,
                                      AVCaptureSessionDidStopRunningNotification]) {
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(interrupted:) name:name object:self.session];
    }
    dispatch_async(self.queue, ^{
        if (self.stopped) return;
        [self.session startRunning];
        if (!self.session.running) [self fail:@"No pude iniciar la cámara."];
    });
}

- (void)stop {
    self.stopped = YES;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    dispatch_async(self.queue, ^{
        [self.output setSampleBufferDelegate:nil queue:NULL];
        [self.session stopRunning];
    });
}

// Convert Vision's bottom-left coordinates into the joint order and top-left
// coordinates expected by the gesture classifier shared with the web widget.
static NSArray *landmarks(VNHumanHandPoseObservation *hand, CGFloat aspectRatio) {
    NSArray *keys = @[
        VNHumanHandPoseObservationJointNameWrist,
        VNHumanHandPoseObservationJointNameThumbCMC, VNHumanHandPoseObservationJointNameThumbMP,
        VNHumanHandPoseObservationJointNameThumbIP, VNHumanHandPoseObservationJointNameThumbTip,
        VNHumanHandPoseObservationJointNameIndexMCP, VNHumanHandPoseObservationJointNameIndexPIP,
        VNHumanHandPoseObservationJointNameIndexDIP, VNHumanHandPoseObservationJointNameIndexTip,
        VNHumanHandPoseObservationJointNameMiddleMCP, VNHumanHandPoseObservationJointNameMiddlePIP,
        VNHumanHandPoseObservationJointNameMiddleDIP, VNHumanHandPoseObservationJointNameMiddleTip,
        VNHumanHandPoseObservationJointNameRingMCP, VNHumanHandPoseObservationJointNameRingPIP,
        VNHumanHandPoseObservationJointNameRingDIP, VNHumanHandPoseObservationJointNameRingTip,
        VNHumanHandPoseObservationJointNameLittleMCP, VNHumanHandPoseObservationJointNameLittlePIP,
        VNHumanHandPoseObservationJointNameLittleDIP, VNHumanHandPoseObservationJointNameLittleTip,
    ];
    NSDictionary *joints = [hand recognizedPointsForJointsGroupName:VNHumanHandPoseObservationJointsGroupNameAll error:nil];
    NSMutableArray *points = [NSMutableArray arrayWithCapacity:keys.count];
    for (NSString *key in keys) {
        VNRecognizedPoint *point = joints[key];
        [points addObject:@{@"x": @(point.x), @"y": @(1 - point.y), @"confidence": @(point.confidence)}];
    }
    NSMutableDictionary *wrist = [points.firstObject mutableCopy];
    wrist[@"aspectRatio"] = @(aspectRatio);
    points[0] = wrist;
    return points;
}

- (void)captureOutput:(AVCaptureOutput *)output didOutputSampleBuffer:(CMSampleBufferRef)sample
       fromConnection:(AVCaptureConnection *)connection {
    // Keep at most one result in flight. A delayed UI must never replay a queue of gestures.
    if (self.stopped || dispatch_semaphore_wait(self.frameSlot, DISPATCH_TIME_NOW) != 0) return;
    NSTimeInterval time = NSProcessInfo.processInfo.systemUptime;
    VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCMSampleBuffer:sample options:@{}];
    if (![handler performRequests:@[self.detector] error:nil]) {
        dispatch_semaphore_signal(self.frameSlot);
        [self fail:@"No pude reconocer los gestos."];
        return;
    }
    NSMutableArray *hands = [NSMutableArray new];
    CVPixelBufferRef frame = CMSampleBufferGetImageBuffer(sample);
    CGFloat ratio = frame ? (CGFloat)CVPixelBufferGetWidth(frame) / CVPixelBufferGetHeight(frame) : 4.0 / 3.0;
    for (VNHumanHandPoseObservation *hand in self.detector.results) [hands addObject:landmarks(hand, ratio)];
    dispatch_async(dispatch_get_main_queue(), ^{
        if (simulation.camera == self && simulation.preview.window.isKeyWindow &&
            time > simulation.lastAction && NSProcessInfo.processInfo.systemUptime - time < 0.3) {
            [simulation apply:@"frame" hands:hands time:time];
        }
        dispatch_semaphore_signal(self.frameSlot);
    });
}
@end

void pet_alert_camera(bool show, const char *script, const char *shader, bool reduced) {
    if (!show) {
        if (simulation.alertRevision) [simulation close];
        return;
    }
    if (!simulation) {
        JSContext *context = [JSContext new];
        [context evaluateScript:[NSString stringWithUTF8String:script]];
        JSValue *update = [context[@"alertThumb"] callWithArguments:@[]];
        if (!update || update.isUndefined || context.exception) return;
        simulation = [PetSimulation new];
        simulation.update = update;
        simulation.tracking = [[PetMetalEffect alloc] initWithSource:shader name:@"hand"];
        simulation.preview = [[PetCameraView alloc] initWithFrame:NSZeroRect];
        roundView(simulation.preview, brand(0x0D0B2D), 9);
        simulation.cameraStatus = label(simulation.preview, @"Cámara…", NSZeroRect, barlow(12, YES), NSColor.whiteColor);
        simulation.cameraStatus.drawsBackground = YES;
        simulation.cameraStatus.backgroundColor = [brand(0x0D0B2D) colorWithAlphaComponent:0.8];
        simulation.awaitingPermission = YES;
    } else if (!simulation.alertRevision) {
        return;
    }
    // Revision changes invalidate captured frames and undelivered approvals together.
    simulation.alertRevision++;
    simulation.reduced = reduced;
    simulation.thumbPending = NO;
    simulation.lastAction = NSProcessInfo.processInfo.systemUptime;
}

bool pet_take_alert_thumb(void) {
    if (!simulation.alertRevision || !simulation.thumbPending) return false;
    simulation.thumbPending = NO;
    return simulation.preview.window.isKeyWindow && simulation.video != nil;
}

void pet_close_gesture(void) {
    [simulation close];
}

void pet_gesture_layout(void *view, int top, int width, int height, int radius) {
    if (!simulation) return;
    if (top < 0) {
        [simulation close];
        return;
    }
    NSView *canvas = (__bridge NSView *)view;
    NSRect bounds = canvas.frame;
    CGFloat y = canvas.superview.isFlipped ? NSMinY(bounds) + top : NSMaxY(bounds) - top - height;
    NSRect frame = NSMakeRect(NSMinX(bounds), y, width, height);
    if (simulation.alertRevision) {
        // Keep the same upper-right inset as the camera slot in alert_popup.
        frame = NSMakeRect(NSMaxX(frame) - 120, canvas.superview.isFlipped ? y + 40 : NSMaxY(frame) - 118, 104, 78);
        radius = 9;
    }
    simulation.preview.layer.cornerRadius = radius;
    [simulation mount:canvas frame:frame];
}

void pet_gesture(const char *ticker, const char *market, const char *price, unsigned quantity,
                 const char *currency, const char *script, const char *shader, bool buy, bool reduced, const char *rate) {
    if (simulation) return;
    JSContext *context = [JSContext new];
    [context evaluateScript:[NSString stringWithUTF8String:script]];
    NSString *symbol = [NSString stringWithUTF8String:ticker];
    NSString *code = [NSString stringWithUTF8String:currency];
    NSString *unitPrice = [NSString stringWithUTF8String:price];
    JSValue *update = [context[@"simulation"] callWithArguments:@[symbol, unitPrice, code, @(quantity), @(quantityScale)]];
    if (!update || update.isUndefined || context.exception) {
        pet_emit(PetError, @"Revisá el precio y la cantidad.", 0);
        return;
    }
    simulation = [PetSimulation new];
    simulation.tracking = [[PetMetalEffect alloc] initWithSource:shader name:@"hand"];
    simulation.update = update;
    simulation.symbol = symbol;
    simulation.market = [NSString stringWithUTF8String:market];
    simulation.currency = code;
    if (rate && *rate) {
        NSDecimalNumber *mep = [NSDecimalNumber decimalNumberWithString:[NSString stringWithUTF8String:rate]];
        if ([mep compare:NSDecimalNumber.zero] == NSOrderedDescending) simulation.rate = mep;
    }
    simulation.reduced = reduced;
    [simulation showPrice:unitPrice buy:buy];
}
