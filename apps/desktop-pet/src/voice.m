#import "voice.h"
#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>
#import <Speech/Speech.h>
#import <AVFoundation/AVFoundation.h>
#include <math.h>

static NSString *const whisperPath = @"/opt/homebrew/bin/whisper-cli";
static NSString *const whisperPrompt =
    @"Tori, avisame cuando SPY llegue a un precio en dólares. Creame una alerta si BTC sube o baja en pesos. "
    @"Avisame si el CEDEAR de Apple sube. ETF, QQQ, AAPL, NVDA, MELI, GGAL, YPF, Bitcoin, Ethereum, "
    @"ETH, Solana, USDC y Mercado Libre.";

static NSArray<NSString *> *availableWhisperModels(void) {
    NSFileManager *files = NSFileManager.defaultManager;
    if (![files isExecutableFileAtPath:whisperPath]) return @[];
    NSString *directory = [NSHomeDirectory() stringByAppendingPathComponent:@".cache/iol-pet"];
    NSMutableArray<NSString *> *models = [NSMutableArray array];
    for (NSString *name in @[@"ggml-large-v3-turbo-q5_0.bin", @"ggml-small-q5_1.bin"]) {
        NSString *path = [directory stringByAppendingPathComponent:name];
        if ([files isReadableFileAtPath:path]) [models addObject:path];
    }
    return models;
}

static NSMutableArray<NSArray *> *events;
static NSString *lastText;
static EventHotKeyRef hotKey;
static EventHandlerRef hotKeyHandler;

static void emitTranscript(NSString *text) {
    // The Spanish parser folds accented vowels as single Unicode characters.
    pet_emit(PetTranscript, text.precomposedStringWithCanonicalMapping, 0);
}

void pet_emit(PetInput kind, NSString *text, unsigned quantity) {
    [events addObject:@[@(kind), text ?: @"", @(quantity)]];
}

void pet_discard_gesture(void) {
    pet_close_gesture();
    // A new trade may open before GPUI's next poll of the old panel's close event.
    for (NSArray *event in events.reverseObjectEnumerator.allObjects) {
        int kind = [event[0] intValue];
        if (kind == PetGesture || kind == PetGestureCancelled) {
            [events removeObjectIdenticalTo:event];
        }
    }
}

int pet_voice_next(const char **text, unsigned *quantity) {
    NSArray *next = events.firstObject;
    lastText = next[1];
    if (!next) return 0;
    [events removeObjectAtIndex:0];
    *text = lastText.UTF8String;
    *quantity = [next[2] unsignedIntValue];
    return [next[0] intValue];
}

static NSPanel *recordingIndicator(void) {
    NSRect frame = NSMakeRect(0, 0, 208, 44);
    NSPanel *panel = [[NSPanel alloc] initWithContentRect:frame
        styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
        backing:NSBackingStoreBuffered defer:NO];
    panel.opaque = NO;
    panel.backgroundColor = NSColor.clearColor;
    panel.level = NSStatusWindowLevel;
    panel.hidesOnDeactivate = NO;
    panel.ignoresMouseEvents = YES;
    panel.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces |
        NSWindowCollectionBehaviorFullScreenAuxiliary;
    NSView *content = [[NSView alloc] initWithFrame:frame];
    panel.contentView = content;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        if (!NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceTransparency) {
            NSGlassEffectView *glass = [[NSGlassEffectView alloc] initWithFrame:frame];
            glass.cornerRadius = 22;
            panel.contentView = glass;
            glass.contentView = content;
        }
    }
#endif
    if (panel.contentView == content) {
        content.wantsLayer = YES;
        content.layer.cornerRadius = 22;
        content.layer.backgroundColor = NSColor.windowBackgroundColor.CGColor;
    }
    NSImageView *icon = [NSImageView imageViewWithImage:
        [NSImage imageWithSystemSymbolName:@"waveform" accessibilityDescription:nil]];
    icon.frame = NSMakeRect(18, 10, 24, 24);
    icon.contentTintColor = NSColor.systemRedColor;
    [content addSubview:icon];
    NSTextField *label = [NSTextField labelWithString:@"Te escucho…"];
    label.font = [NSFont systemFontOfSize:16 weight:NSFontWeightSemibold];
    label.frame = NSMakeRect(54, 10, 144, 24);
    [content addSubview:label];
    NSRect screen = NSScreen.mainScreen.visibleFrame;
    [panel setFrameOrigin:NSMakePoint(NSMidX(screen) - 104, NSMinY(screen) + 48)];
    [panel orderFrontRegardless];
    return panel;
}

static const float silenceDecibels = -160;

static float bufferDecibels(AVAudioPCMBuffer *buffer) {
    float *const *channels = buffer.floatChannelData;
    AVAudioFrameCount count = buffer.frameLength;
    if (!channels || !count) return silenceDecibels;
    float power = 0;
    NSUInteger stride = buffer.stride;
    for (AVAudioFrameCount i = 0; i < count; i++) {
        float sample = channels[0][i * stride];
        power += sample * sample;
    }
    return power > 0 ? 10 * log10f(power / count) : silenceDecibels;
}

// Whisper can invent a transcript on silence, even with temperature fallback disabled.
static BOOL hasAudibleSamples(NSURL *url) {
    AVAudioFile *file = [[AVAudioFile alloc] initForReading:url error:nil];
    if (!file) return NO;
    AVAudioPCMBuffer *buffer = [[AVAudioPCMBuffer alloc] initWithPCMFormat:file.processingFormat
        frameCapacity:1024];
    while ([file readIntoBuffer:buffer error:nil] && buffer.frameLength) {
        if (bufferDecibels(buffer) > -55) return YES;
    }
    return NO;
}

typedef struct {
    float noiseFloor;
    float level;
    NSTimeInterval lastTime;
} VoiceMeter;

static float updateVoiceMeter(VoiceMeter *meter, float decibels, NSTimeInterval now) {
    if (!meter->lastTime) {
        meter->noiseFloor = -60;
        meter->lastTime = now;
    }
    float elapsed = now - meter->lastTime;
    meter->lastTime = now;

    // Follow steady room noise slowly, and recover sensitivity quickly during pauses.
    if (decibels < -35) {
        float ambient = fmaxf(-60, fminf(-40, decibels));
        float adaptation = ambient < meter->noiseFloor ? 0.05f : 0.6f;
        meter->noiseFloor += (ambient - meter->noiseFloor) * (1 - expf(-elapsed / adaptation));
    }

    float gate = meter->noiseFloor + 5;
    float speech = fmaxf(0, fminf(1, (decibels - gate) / (-16 - gate)));
    float target = powf(speech, 0.75f);
    float duration = target > meter->level ? 0.012f : 0.055f;
    meter->level += (target - meter->level) * (1 - expf(-elapsed / duration));
    if (target == 0 && meter->level < 0.01f) meter->level = 0;
    return meter->level;
}

@interface PetDictation : NSObject {
    VoiceMeter _meter;
}
@property(atomic) float engineDecibels;
@property(nonatomic) AVAudioEngine *engine;
@property(nonatomic) AVAudioRecorder *recorder;
@property(nonatomic, copy) NSArray<NSString *> *models;
@property(nonatomic) NSURL *folder;
@property(nonatomic) NSTask *job;
@property(nonatomic) SFSpeechAudioBufferRecognitionRequest *request;
@property(nonatomic) SFSpeechRecognitionTask *task;
@property(nonatomic) SFSpeechRecognizer *recognizer;
@property(nonatomic) NSPanel *indicator;
@property(nonatomic) BOOL released;
- (float)level;
- (void)authorize;
- (void)finish;
- (void)cancel;
@end

static PetDictation *dictation;

@implementation PetDictation
- (float)level {
    float decibels;
    if (_recorder.recording) {
        [_recorder updateMeters];
        decibels = [_recorder averagePowerForChannel:0];
    } else if (_engine.running) {
        decibels = self.engineDecibels;
    } else {
        return 0;
    }
    return updateVoiceMeter(&_meter, decibels, NSProcessInfo.processInfo.systemUptime);
}

- (void)stopAudio {
    if (!_engine && !_recorder) return;
    [_recorder stop];
    _recorder = nil;
    [_engine stop];
    [_engine.inputNode removeTapOnBus:0];
    _engine = nil;
    [_request endAudio];
    [_indicator orderOut:nil];
    _indicator = nil;
    pet_emit(PetStopped, nil, 0);
}

- (void)cancel {
    [self stopAudio];
    if (self.job.running) [self.job terminate];
    self.job = nil;
    if (self.folder) [NSFileManager.defaultManager removeItemAtURL:self.folder error:nil];
    self.folder = nil;
    [_task cancel];
    _task = nil;
    if (dictation == self) dictation = nil;
}

- (void)fail:(NSString *)message {
    if (dictation != self) return;
    [self cancel];
    pet_emit(PetError, message, 0);
}

- (void)recordWhisper {
    if (dictation != self) return;
    NSURL *directory = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:NSUUID.UUID.UUIDString] isDirectory:YES];
    if (![NSFileManager.defaultManager createDirectoryAtURL:directory withIntermediateDirectories:NO
        attributes:@{ NSFilePosixPermissions: @0700 } error:nil]) {
        [self fail:@"No pude preparar el dictado."];
        return;
    }
    self.folder = directory;
    NSDictionary *settings = @{AVFormatIDKey: @(kAudioFormatLinearPCM), AVSampleRateKey: @16000,
        AVNumberOfChannelsKey: @1, AVLinearPCMBitDepthKey: @16, AVLinearPCMIsFloatKey: @NO,
        AVLinearPCMIsBigEndianKey: @NO};
    self.recorder = [[AVAudioRecorder alloc] initWithURL:[directory URLByAppendingPathComponent:@"command.wav"]
        settings:settings error:nil];
    self.recorder.meteringEnabled = YES;
    if (![self.recorder recordForDuration:20]) {
        [self fail:@"No pude abrir el micrófono. Revisá el permiso de IOL Pet."];
        return;
    }
    self.indicator = recordingIndicator();
    pet_emit(PetListening, nil, 0);
    __weak PetDictation *weakSelf = self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 20 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        [weakSelf finish];
    });
}

- (void)transcribe:(NSURL *)url modelIndex:(NSUInteger)index {
    NSTask *job = [NSTask new];
    job.executableURL = [NSURL fileURLWithPath:whisperPath];
    // A bare $ loses the distinction between spoken pesos and dollars.
    job.arguments = @[@"-m", self.models[index], @"-f", url.path, @"-l", @"es", @"-dev", @"0",
        @"-fa", @"-nt", @"-nf", @"-t", @"4", @"-bs", @"5", @"-bo", @"5",
        @"--suppress-regex", @" ?[$]", @"--prompt", whisperPrompt];
    job.environment = @{@"HOME": NSHomeDirectory(), @"PATH": @"/usr/bin:/bin"};
    job.standardInput = NSFileHandle.fileHandleWithNullDevice;
    NSPipe *output = [NSPipe pipe], *log = [NSPipe pipe];
    job.standardOutput = output;
    job.standardError = log;
    if (![job launchAndReturnError:nil]) {
        [self fail:@"No pude iniciar Whisper en esta Mac."];
        return;
    }
    self.job = job;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSData *diagnostics = [log.fileHandleForReading readDataToEndOfFile];
        NSData *data = [output.fileHandleForReading readDataToEndOfFile];
        [job waitUntilExit];
        NSString *backend = [[NSString alloc] initWithData:diagnostics encoding:NSUTF8StringEncoding];
        NSString *words = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        NSString *text = [words stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        dispatch_async(dispatch_get_main_queue(), ^{
            if (dictation != self) return;
            if (job.terminationStatus && index + 1 < self.models.count) {
                [self transcribe:url modelIndex:index + 1];
            } else if (![backend containsString:@"using MTL0 backend"]) {
                [self fail:@"Whisper no pudo usar Metal en esta Mac."];
            } else if (job.terminationStatus || !text.length) {
                [self fail:@"No te entendí. Mantené Hablar mientras hablás."];
            } else {
                [self cancel];
                emitTranscript(text);
            }
        });
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 15 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (self.job == job) [self fail:@"El dictado tardó demasiado. Volvé a intentar."];
    });
}

- (void)finish {
    if (_released) return;
    _released = YES;
    if (_recorder) {
        if (_recorder.recording && _recorder.currentTime < 0.25) {
            [self fail:@"Mantené apretado mientras hablás y soltá al terminar."];
            return;
        }
        NSURL *url = _recorder.url;
        [self stopAudio];
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
            BOOL audible = hasAudibleSamples(url);
            dispatch_async(dispatch_get_main_queue(), ^{
                if (dictation != self) return;
                if (audible) [self transcribe:url modelIndex:0];
                else [self fail:@"No detecté audio. Acercate al micrófono y volvé a hablar."];
            });
        });
        return;
    }
    if (!_engine) {
        [self fail:@"Esperá a ver «Te escucho…» antes de soltar."];
        return;
    }
    [self stopAudio];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        [self fail:@"No te entendí. Volvé a hablar."];
    });
}

- (void)record {
    if (dictation != self) return;
    // Never send a spoken financial query to a remote transcription service.
    for (NSString *locale in @[@"es-AR", @"es-MX", @"es-ES", @"es-US"]) {
        _recognizer = [[SFSpeechRecognizer alloc] initWithLocale:[NSLocale localeWithLocaleIdentifier:locale]];
        if (_recognizer.supportsOnDeviceRecognition && _recognizer.available) break;
    }
    if (!_recognizer.supportsOnDeviceRecognition || !_recognizer.available) {
        [self fail:@"Activá Dictado en español sin conexión en Ajustes del Sistema."];
        return;
    }
    AVAudioEngine *engine = [AVAudioEngine new];
    AVAudioInputNode *input = engine.inputNode;
    AVAudioFormat *format = [input outputFormatForBus:0];
    if (!format.channelCount || format.sampleRate <= 0) {
        [self fail:@"Verificá el micrófono en Ajustes del Sistema."];
        return;
    }
    SFSpeechAudioBufferRecognitionRequest *request = [SFSpeechAudioBufferRecognitionRequest new];
    request.requiresOnDeviceRecognition = YES;
    request.shouldReportPartialResults = NO;
    request.contextualStrings = @[@"Tori", @"IOL", @"alerta de precio", @"avisame", @"creame una alerta",
        @"CEDEAR", @"ETF", @"SPY", @"QQQ", @"AAPL", @"NVDA", @"MELI", @"GGAL", @"YPF", @"BTC",
        @"ETH", @"SOL", @"USDC", @"Bitcoin", @"Ethereum", @"Solana", @"Mercado Libre"];
    _request = request;
    __weak PetDictation *weakSelf = self;
    self.engineDecibels = silenceDecibels;
    AVAudioNodeTapBlock tap = ^(AVAudioPCMBuffer *buffer, AVAudioTime *time) {
        weakSelf.engineDecibels = bufferDecibels(buffer);
        [request appendAudioPCMBuffer:buffer];
    };
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
    if (@available(macOS 27.0, *)) {
        if (![input installTapOnBus:0 bufferSize:4096 format:format error:nil block:tap]) {
            [self fail:@"No pude abrir el micrófono."];
            return;
        }
    } else
#endif
    {
        [input installTapOnBus:0 bufferSize:4096 format:format block:tap];
    }
    _engine = engine;
    if (![engine startAndReturnError:nil]) {
        [self fail:@"No pude iniciar el micrófono."];
        return;
    }
    _indicator = recordingIndicator();
    pet_emit(PetListening, nil, 0);
    _task = [_recognizer recognitionTaskWithRequest:request resultHandler:
        ^(SFSpeechRecognitionResult *result, NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            PetDictation *current = weakSelf;
            if (!current || dictation != current) return;
            if (result.isFinal && result.bestTranscription.formattedString.length) {
                [current cancel];
                emitTranscript(result.bestTranscription.formattedString);
            } else if (error || result.isFinal) {
                [current fail:@"No te entendí. Volvé a hablar."];
            }
        });
    }];
    // A missed release event must not leave the microphone open.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 20 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        [weakSelf finish];
    });
}

- (void)authorize {
    NSBundle *bundle = NSBundle.mainBundle;
    if (![bundle objectForInfoDictionaryKey:@"NSMicrophoneUsageDescription"] ||
        ![bundle objectForInfoDictionaryKey:@"NSSpeechRecognitionUsageDescription"]) {
        [self fail:@"Instalá IOL Pet como app para usar la voz."];
        return;
    }
    self.models = availableWhisperModels();
    if (self.models.count) {
        [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted) {
            dispatch_async(dispatch_get_main_queue(), ^{
                if (granted) [self recordWhisper];
                else [self fail:@"Habilitá el micrófono en Privacidad y seguridad."];
            });
        }];
        return;
    }
    [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus status) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (dictation != self) return;
            if (status != SFSpeechRecognizerAuthorizationStatusAuthorized) {
                [self fail:@"Habilitá Reconocimiento de voz en Privacidad y seguridad."];
                return;
            }
            [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    if (granted) [self record];
                    else [self fail:@"Habilitá el micrófono en Privacidad y seguridad."];
                });
            }];
        });
    }];
}
@end

float pet_voice_level(void) {
    return [dictation level];
}

void pet_voice_listen(bool active) {
    if (!active) {
        [dictation finish];
    } else if (!dictation || dictation.released) {
        [dictation cancel];
        dictation = [PetDictation new];
        [dictation authorize];
    }
}

static OSStatus onHotKey(EventHandlerCallRef handler, EventRef event, void *context) {
    EventHotKeyID key;
    if (GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, NULL, sizeof(key),
                          NULL, &key) != noErr || key.signature != 'IOLV') return eventNotHandledErr;
    pet_voice_listen(GetEventKind(event) == kEventHotKeyPressed);
    return noErr;
}

void pet_voice_start(void) {
    events = [NSMutableArray new];
    EventTypeSpec types[] = {
        {kEventClassKeyboard, kEventHotKeyPressed},
        {kEventClassKeyboard, kEventHotKeyReleased}
    };
    EventTargetRef app = GetApplicationEventTarget();
    if (InstallEventHandler(app, onHotKey, 2, types, NULL, &hotKeyHandler) != noErr ||
        RegisterEventHotKey(kVK_Space, controlKey | optionKey, (EventHotKeyID){'IOLV', 1},
                            app, 0, &hotKey) != noErr) {
        pet_emit(PetError, @"Atajo de voz ocupado. Usá el botón de la mascota.", 0);
    }
}

void pet_voice_stop(void) {
    if (hotKey) UnregisterEventHotKey(hotKey);
    if (hotKeyHandler) RemoveEventHandler(hotKeyHandler);
    hotKey = NULL;
    hotKeyHandler = NULL;
    [dictation cancel];
    pet_close_gesture();
    events = nil;
    lastText = nil;
}
