#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef id _Nullable (^NativueNativeFunction)(NSArray *arguments);

/**
 * A Hermes runtime (JavaScriptRuntime.mm) with `functions` (NativueNativeFunction blocks: Swift closures
 * converted with `as @convention(block)`) installed as `globalThis.__native`. Values
 * cross as NSNull, NSNumber (booleans as kCFBooleanTrue/False), NSString, NSArray and NSDictionary. Use
 * it from one thread at a time.
 */
NS_SWIFT_NAME(JavaScriptRuntime)
@interface NativueJavaScriptRuntime : NSObject

- (instancetype)initWithFunctions:(NSDictionary<NSString *, id> *)functions
                          onError:(void (^)(NSString *message, NSString *stack))onError NS_DESIGNATED_INITIALIZER;

- (instancetype)init NS_UNAVAILABLE;

/// JavaScript (UTF-8) or Hermes bytecode: Hermes tells them apart.
- (void)evaluate:(NSData *)bundle sourceURL:(NSString *)sourceURL;

/// Calls a global function, if the bundle defined it.
- (void)call:(NSString *)functionName arguments:(NSArray *)arguments;

// Development builds: Hermes's Chrome DevTools agent, whose messages Debugger.swift relays. Release
// builds have none, and these do nothing.

/// The agent's messages to DevTools, from any thread.
@property (nonatomic, copy, nullable) void (^onDebuggerMessage)(NSString *message);

/// The agent has work for the JS queue: call runDebuggerTasks there.
@property (nonatomic, copy, nullable) void (^onDebuggerTasks)(void);

/// `state`: what the previous runtime's stopDebugger returned (NULL for none), to keep its breakpoints.
/// Then the domains DevTools had enabled, which the new agent enables without a command.
- (void)startDebuggerWithState:(nullable void *)state
                 enableRuntime:(BOOL)enableRuntime
                enableDebugger:(BOOL)enableDebugger;

/// With keepsState, the agent's state, for the next runtime's startDebugger (NULL without an agent).
- (nullable void *)stopDebuggerKeepingState:(BOOL)keepsState NS_SWIFT_NAME(stopDebugger(keepingState:));

/// A state stopDebugger kept that no runtime takes.
+ (void)discardDebuggerState:(nullable void *)state;

/// From any thread: DevTools' messages also come while the JS queue is paused at a breakpoint.
- (void)handleDebuggerMessage:(NSString *)message;

/// On the JS queue, after onDebuggerTasks.
- (void)runDebuggerTasks;

@end

NS_ASSUME_NONNULL_END
