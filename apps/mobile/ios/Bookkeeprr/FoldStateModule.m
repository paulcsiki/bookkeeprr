#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

// Swift implementation: FoldStateModule.swift (iOS 27.1+ hinge, no-op elsewhere).
@interface RCT_EXTERN_MODULE (BookkeeprrFoldState, RCTEventEmitter)
RCT_EXTERN_METHOD(getCurrent : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
@end
