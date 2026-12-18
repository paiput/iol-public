#import <Foundation/Foundation.h>

typedef NS_ENUM(int, PetInput) {
    PetListening = 1, PetStopped, PetTranscript, PetError, PetGesture, PetGestureCancelled
};

void pet_emit(PetInput kind, NSString *text, unsigned quantity);
void pet_close_gesture(void);
void pet_alert_camera(bool show, const char *script, const char *shader, bool reduced);
bool pet_take_alert_thumb(void);
void pet_discard_gesture(void);
void pet_gesture(const char *ticker, const char *market, const char *price, unsigned quantity,
                 const char *currency, const char *script, const char *shader, bool buy, bool reduced, const char *rate);
void pet_gesture_layout(void *view, int top, int width, int height, int radius);
