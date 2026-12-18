#import "voice.h"
#import <AppKit/AppKit.h>
#import <Metal/Metal.h>
#import <QuartzCore/CAMetalLayer.h>

static NSWindow *windowForView(void *view) {
    return ((__bridge NSView *)view).window;
}

static CAMetalLayer *metalLayer(CALayer *layer) {
    if ([layer isKindOfClass:CAMetalLayer.class]) return (CAMetalLayer *)layer;
    for (CALayer *child in layer.sublayers) {
        CAMetalLayer *result = metalLayer(child);
        if (result) return result;
    }
    return nil;
}

bool pet_configure(void *view) {
    NSWindow *window = windowForView(view);
    CAMetalLayer *layer = metalLayer(((__bridge NSView *)view).layer);
    if (!window || !layer.device) return false;
    NSLog(@"GPUI device: %@ (Metal), window %ld", layer.device.name, (long)window.windowNumber);
    [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
    layer.opaque = NO;
    window.opaque = NO;
    window.backgroundColor = NSColor.clearColor;
    window.hasShadow = NO;
    // GPUI creates a titled panel even with a transparent title bar. AppKit can
    // restore the window buttons on hover unless the panel itself is borderless.
    window.styleMask = NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel;
    window.hidesOnDeactivate = NO;
    window.level = NSFloatingWindowLevel;
    window.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces |
        NSWindowCollectionBehaviorFullScreenAuxiliary | NSWindowCollectionBehaviorStationary;
    window.ignoresMouseEvents = YES;
    return true;
}

#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
@interface IOLBackdrop : NSView
@property(nonatomic, readonly) BOOL reducesTransparency;
@end
@implementation IOLBackdrop
- (instancetype)initWithFrame:(NSRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        NSWorkspace *workspace = NSWorkspace.sharedWorkspace;
        _reducesTransparency = workspace.accessibilityDisplayShouldReduceTransparency;
        [workspace.notificationCenter addObserver:self selector:@selector(displayOptionsChanged:)
            name:NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification object:nil];
    }
    return self;
}

- (void)displayOptionsChanged:(NSNotification *)notification {
    _reducesTransparency = NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceTransparency;
    if (_reducesTransparency && !self.hidden) self.hidden = YES;
}

- (NSView *)hitTest:(NSPoint)point {
    return nil;
}
@end

static IOLBackdrop *backdrop;

API_AVAILABLE(macos(26.0))
static NSGlassEffectView *makeGlass(NSRect frame) {
    NSGlassEffectView *glass = [[NSGlassEffectView alloc] initWithFrame:frame];
    glass.style = NSGlassEffectViewStyleRegular;
    NSView *content = [[NSView alloc] initWithFrame:glass.bounds];
    content.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    glass.contentView = content;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
    if (@available(macOS 27.0, *)) glass.effectIsInteractive = YES;
#endif
    return glass;
}
#endif

bool pet_reduces_motion(void) {
    return NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion;
}

double pet_double_click_interval(void) {
    return NSEvent.doubleClickInterval;
}

uint64_t pet_key_down_id(void) {
    // AppKit can offer the same event more than once. A weak reference distinguishes
    // new presses and auto-repeats without keeping the user's keystroke alive.
    static __weak NSEvent *previous;
    static uint64_t sequence;
    NSEvent *event = NSApp.currentEvent;
    if (event.type != NSEventTypeKeyDown) return 0;
    if (event != previous) {
        previous = event;
        ++sequence;
    }
    return sequence;
}

bool pet_glass(void *view, int top, int width, int height, int radius, bool dark) {
    pet_gesture_layout(view, top, width, height, radius);
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        NSView *canvas = (__bridge NSView *)view;
        static NSGlassEffectView *glass;
        NSView *host = canvas.superview;
        if (!host || top < 0 || width <= 0 || height <= 0) {
            if (backdrop && !backdrop.hidden) backdrop.hidden = YES;
            return false;
        }
        NSRect bounds = canvas.frame;
        CGFloat y = host.isFlipped ? NSMinY(bounds) + top : NSMaxY(bounds) - top - height;
        NSRect frame = NSMakeRect(NSMinX(bounds), y, width, height);
        if (!backdrop) {
            backdrop = [[IOLBackdrop alloc] initWithFrame:frame];
            backdrop.autoresizingMask = host.isFlipped ? NSViewMaxYMargin : NSViewMinYMargin;
        }
        if (backdrop.reducesTransparency) return false;
        if (!NSEqualRects(frame, backdrop.frame)) backdrop.frame = frame;
        if (!glass) {
            glass = makeGlass(backdrop.bounds);
            glass.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
            glass.contentView.wantsLayer = YES;
            [backdrop addSubview:glass];
        }
        // GPUI owns the Metal surface. Its sibling receives the system backdrop
        // without intercepting input or covering any GPUI-drawn content.
        if (backdrop.superview != host) {
            [backdrop removeFromSuperview];
            [host addSubview:backdrop positioned:NSWindowBelow relativeTo:canvas];
        }
        if (glass.cornerRadius != radius) glass.cornerRadius = radius;
        if (glass.contentView.layer.cornerRadius != radius) glass.contentView.layer.cornerRadius = radius;
        NSAppearanceName name = dark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua;
        if (![backdrop.appearance.name isEqualToString:name]) {
            backdrop.appearance = [NSAppearance appearanceNamed:name];
            glass.contentView.layer.backgroundColor = dark ? NULL :
                [NSColor colorWithSRGBRed:0.957 green:0.957 blue:1.0 alpha:0.64].CGColor;
            glass.tintColor = dark ? nil : [NSColor colorWithSRGBRed:0.97 green:0.97 blue:1.0 alpha:0.23];
        }
        if (backdrop.hidden) backdrop.hidden = NO;
        return true;
    }
#endif
    return false;
}

// Use the desktop origin, independent of the window being moved. Negating
// AppKit Y gives the same downward-positive coordinates as GPUI.
typedef struct { int left, top, width, height; } PetScreen;

PetScreen pet_screen(bool usePoint, int x, int y) {
    NSScreen *display = NSScreen.mainScreen;
    if (usePoint) {
        for (NSScreen *candidate in NSScreen.screens) {
            if (NSPointInRect(NSMakePoint(x, -(CGFloat)y), candidate.frame)) {
                display = candidate;
                break;
            }
        }
    }
    NSRect bounds = display.visibleFrame;
    return (PetScreen){ (int)NSMinX(bounds), (int)-NSMaxY(bounds),
                        (int)NSWidth(bounds), (int)NSHeight(bounds) };
}

void pet_place(void *view, int x, int y, int width, int height) {
    NSWindow *window = windowForView(view);
    static NSRect requestedFrame;
    static BOOL resizePending;
    requestedFrame = NSMakeRect(x, -y - height, width, height);
    if (resizePending) return;
    if (NSEqualSizes(window.frame.size, requestedFrame.size)) {
        [window setFrameOrigin:requestedFrame.origin];
        return;
    }
    // AppKit calls GPUI's resize callback synchronously. Let the current GPUI
    // update finish before changing the Metal surface and its origin together.
    resizePending = YES;
    dispatch_async(dispatch_get_main_queue(), ^{
        resizePending = NO;
        [window setFrame:requestedFrame display:NO];
    });
}

bool pet_pointer(int *x, int *y) {
    NSPoint point = NSEvent.mouseLocation;
    *x = (int)round(point.x);
    *y = (int)round(-point.y);
    return (NSEvent.pressedMouseButtons & 1) != 0;
}

void pet_input(void *view, bool enabled) {
    NSWindow *window = windowForView(view);
    if (window.ignoresMouseEvents == enabled) window.ignoresMouseEvents = !enabled;
}

void pet_show(void *view, bool visible) {
    NSWindow *window = windowForView(view);
    if (visible) [window orderFrontRegardless];
    else [window orderOut:nil];
}

void pet_focus(void *view, bool open) {
    NSWindow *window = windowForView(view);
    if (open) {
        [NSApp activate];
        [window makeKeyAndOrderFront:nil];
    } else {
        [window resignKeyWindow];
    }
}

@interface IOLMenuTarget : NSObject
@property(nonatomic) int pending;
@end
@implementation IOLMenuTarget
- (void)choose:(NSMenuItem *)sender {
    self.pending = (int)sender.tag;
}
@end

static IOLMenuTarget *target;
static NSStatusItem *status;
static NSMenu *submenu;

static NSImage *menuWordmark(const uint8_t *bytes, size_t length) {
    NSData *data = [NSData dataWithBytes:bytes length:length];
    NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithData:data];
    if (!bitmap.hasAlpha || !bitmap.CGImage) return nil;

    bitmap.size = NSMakeSize(30, 16);
    NSImage *image = [[NSImage alloc] initWithSize:bitmap.size];
    [image addRepresentation:bitmap];
    image.template = YES;
    image.accessibilityDescription = @"IOL Pet";
    return image;
}

void pet_menu_begin(const uint8_t *bytes, size_t length) {
    if (!target) {
        target = [IOLMenuTarget new];
        status = [NSStatusBar.systemStatusBar statusItemWithLength:42];
        NSStatusBarButton *button = status.button;
        button.toolTip = @"IOL Pet";
        button.image = menuWordmark(bytes, length);
        if (button.image) {
            button.imagePosition = NSImageOnly;
            button.imageScaling = NSImageScaleNone;
        } else {
            button.imagePosition = NSNoImage;
            button.title = @"iol";
        }
        status.visible = YES;
    }
    status.menu = [[NSMenu alloc] initWithTitle:@"IOL Pet"];
}

void pet_menu_popup(void) {
    NSPoint point = NSEvent.mouseLocation;
    // AppKit tracks the menu in a nested event loop. Let GPUI finish the click first.
    dispatch_async(dispatch_get_main_queue(), ^{
        [status.menu popUpMenuPositioningItem:nil atLocation:point inView:nil];
    });
}

void pet_menu_add(const char *label, int tag, int group, bool selected) {
    NSString *title = [NSString stringWithUTF8String:label];
    if (!title.length) {
        [status.menu addItem:NSMenuItem.separatorItem];
        return;
    }
    NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:title
        action:tag ? @selector(choose:) : NULL keyEquivalent:@""];
    item.target = target;
    item.tag = tag;
    item.state = selected ? NSControlStateValueOn : NSControlStateValueOff;
    if (group && !tag) {
        submenu = [[NSMenu alloc] initWithTitle:title];
        item.submenu = submenu;
    }
    [(group && tag ? submenu : status.menu) addItem:item];
}

int pet_menu_action(void) {
    int tag = target.pending;
    target.pending = 0;
    return tag;
}
