// The bridge between Bridge.swift and Hermes, through JSI: the iOS side of android/src/main/cpp/bridge.cpp.
// Values cross as Foundation objects, bytes as NSData (back as a Uint8Array). Every call happens on the
// JS queue.
#import "NativueJavaScriptRuntime.h"

#include <hermes/hermes.h>
#include <jsi/jsi.h>

#ifdef HERMES_ENABLE_DEBUGGER
// Hermes's own headers: their warnings aren't ours to fix.
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wshorten-64-to-32"
#include <hermes/DebuggerAPI.h>
#include <hermes/cdp/CDPAgent.h>
#include <hermes/cdp/CDPDebugAPI.h>
#pragma clang diagnostic pop

#include <chrono>
#include <deque>
#include <mutex>
#include <unordered_map>
#endif

#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <vector>

using namespace facebook;

namespace {

// ---------- Strings (UTF-16 both ways, so emoji survive) ----------

NSString *toObjectiveCString(jsi::Runtime &runtime, const jsi::String &string) {
  std::u16string text = string.utf16(runtime);

  return [NSString stringWithCharacters:reinterpret_cast<const unichar *>(text.data()) length:text.size()];
}

jsi::String toJavaScriptString(jsi::Runtime &runtime, NSString *string) {
  std::vector<unichar> characters(string.length);
  [string getCharacters:characters.data() range:NSMakeRange(0, string.length)];

  return jsi::String::createFromUtf16(
      runtime, reinterpret_cast<const char16_t *>(characters.data()), characters.size());
}

std::string toStdString(NSString *string) {
  return string.UTF8String ?: "";
}

NSString *toObjectiveCString(const std::string &string) {
  return [NSString stringWithUTF8String:string.c_str()] ?: @"";
}

// ---------- Bytes ----------

struct Bytes {
  const uint8_t *data;
  size_t size;
};

// An ArrayBuffer, or what a typed array or DataView sees of one. Not copied: use before calling JS again.
std::optional<Bytes> bytesOf(jsi::Runtime &runtime, const jsi::Object &object) {
  if (object.isArrayBuffer(runtime)) {
    jsi::ArrayBuffer buffer = object.getArrayBuffer(runtime);

    return Bytes{buffer.data(runtime), buffer.size(runtime)};
  }

  jsi::Value buffer = object.getProperty(runtime, "buffer");
  if (!buffer.isObject() || !buffer.getObject(runtime).isArrayBuffer(runtime)) return std::nullopt;

  jsi::ArrayBuffer arrayBuffer = buffer.getObject(runtime).getArrayBuffer(runtime);
  auto offset = static_cast<size_t>(object.getProperty(runtime, "byteOffset").asNumber());
  auto length = static_cast<size_t>(object.getProperty(runtime, "byteLength").asNumber());

  return Bytes{arrayBuffer.data(runtime) + offset, length};
}

class OwnedBuffer : public jsi::MutableBuffer {
 public:
  explicit OwnedBuffer(std::vector<uint8_t> bytes) : bytes_(std::move(bytes)) {}

  size_t size() const override {
    return bytes_.size();
  }

  uint8_t *data() override {
    return bytes_.data();
  }

 private:
  std::vector<uint8_t> bytes_;
};

jsi::Value uint8Array(jsi::Runtime &runtime, std::vector<uint8_t> bytes) {
  jsi::ArrayBuffer buffer(runtime, std::make_shared<OwnedBuffer>(std::move(bytes)));

  return runtime.global().getPropertyAsFunction(runtime, "Uint8Array").callAsConstructor(runtime, buffer);
}

// ---------- Values ----------

id toObjectiveC(jsi::Runtime &runtime, const jsi::Value &value);

NSArray *arrayToObjectiveC(jsi::Runtime &runtime, const jsi::Array &array) {
  size_t length = array.size(runtime);
  NSMutableArray *elements = [NSMutableArray arrayWithCapacity:length];

  for (size_t index = 0; index < length; index++) {
    [elements addObject:toObjectiveC(runtime, array.getValueAtIndex(runtime, index))];
  }

  return elements;
}

NSDictionary *objectToObjectiveC(jsi::Runtime &runtime, const jsi::Object &object) {
  jsi::Array names = object.getPropertyNames(runtime);
  size_t count = names.size(runtime);
  NSMutableDictionary *properties = [NSMutableDictionary dictionaryWithCapacity:count];

  for (size_t index = 0; index < count; index++) {
    jsi::String name = names.getValueAtIndex(runtime, index).getString(runtime);
    jsi::Value value = object.getProperty(runtime, jsi::PropNameID::forString(runtime, name));
    if (value.isUndefined()) continue; // `{ badge: undefined }` reads as no badge, not as null

    properties[toObjectiveCString(runtime, name)] = toObjectiveC(runtime, value);
  }

  return properties;
}

// null, undefined, functions and other non-data values become NSNull.
id toObjectiveC(jsi::Runtime &runtime, const jsi::Value &value) {
  if (value.isBool()) return value.getBool() ? @YES : @NO;
  if (value.isNumber()) return @(value.getNumber());
  if (value.isString()) return toObjectiveCString(runtime, value.getString(runtime));
  if (!value.isObject()) return NSNull.null;

  jsi::Object object = value.getObject(runtime);
  if (object.isFunction(runtime)) return NSNull.null;
  if (object.isArray(runtime)) return arrayToObjectiveC(runtime, object.getArray(runtime));
  if (auto bytes = bytesOf(runtime, object)) return [NSData dataWithBytes:bytes->data length:bytes->size];

  return objectToObjectiveC(runtime, object);
}

jsi::Value toJavaScript(jsi::Runtime &runtime, id value);

jsi::Value arrayToJavaScript(jsi::Runtime &runtime, NSArray *elements) {
  jsi::Array array(runtime, elements.count);

  for (NSUInteger index = 0; index < elements.count; index++) {
    array.setValueAtIndex(runtime, index, toJavaScript(runtime, elements[index]));
  }

  return array;
}

// Keys that aren't strings (HTTP header fields can be anything) use their description.
jsi::Value dictionaryToJavaScript(jsi::Runtime &runtime, NSDictionary *properties) {
  jsi::Object object(runtime);

  for (id key in properties) {
    object.setProperty(runtime, toJavaScriptString(runtime, [key description]), toJavaScript(runtime, properties[key]));
  }

  return object;
}

jsi::Value toJavaScript(jsi::Runtime &runtime, id value) {
  if (value == nil || value == NSNull.null) return jsi::Value::null();
  if ([value isKindOfClass:NSNumber.class]) {
    if (CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID()) return jsi::Value([value boolValue]);

    return jsi::Value([value doubleValue]);
  }
  if ([value isKindOfClass:NSString.class]) return toJavaScriptString(runtime, value);
  if ([value isKindOfClass:NSData.class]) {
    NSData *data = value;
    auto bytes = static_cast<const uint8_t *>(data.bytes);

    return uint8Array(runtime, std::vector<uint8_t>(bytes, bytes + data.length));
  }
  if ([value isKindOfClass:NSArray.class]) return arrayToJavaScript(runtime, value);
  if ([value isKindOfClass:NSDictionary.class]) return dictionaryToJavaScript(runtime, value);

  return jsi::Value::undefined();
}

// ---------- Bundle ----------

// Hermes runs bytecode straight from the buffer, so it keeps the data alive as long as it needs it.
class DataBuffer : public jsi::Buffer {
 public:
  explicit DataBuffer(NSData *data) : data_(data) {}

  size_t size() const override {
    return data_.length;
  }

  const uint8_t *data() const override {
    return static_cast<const uint8_t *>(data_.bytes);
  }

 private:
  NSData *data_;
};

// ---------- Blobs ----------

// What __blobCollector returns: when the garbage collector collects it (with the last Blob that holds it),
// it releases the blob's native bytes.
class BlobCollector : public jsi::HostObject {
 public:
  BlobCollector(NativueNativeFunction release, NSString *blobId) : release_(release), blobId_(blobId) {}

  ~BlobCollector() override {
    release_(@[ blobId_ ]);
  }

 private:
  NativueNativeFunction release_;
  NSString *blobId_;
};

void installBlobCollector(jsi::Runtime &runtime, NativueNativeFunction release) {
  auto collector = [release](jsi::Runtime &runtime, const jsi::Value &, const jsi::Value *arguments, size_t count) {
    if (count < 1 || !arguments[0].isString()) throw jsi::JSError(runtime, "__blobCollector needs a blob id");

    NSString *blobId = toObjectiveCString(runtime, arguments[0].getString(runtime));

    return jsi::Value(runtime, jsi::Object::createFromHostObject(runtime, std::make_shared<BlobCollector>(release, blobId)));
  };

  runtime.global().setProperty(
      runtime,
      "__blobCollector",
      jsi::Function::createFromHostFunction(runtime, jsi::PropNameID::forAscii(runtime, "__blobCollector"), 1, collector));
}

}  // namespace

#ifdef HERMES_ENABLE_DEBUGGER
namespace {

// globalThis.__nativueDebuggerConsole(type, ...values): console.ts's calls, for DevTools, with the
// values as they are and the stack. Hermes keeps the last ones for a DevTools that attaches later.
void installDebuggerConsole(facebook::hermes::HermesRuntime &hermes, facebook::hermes::cdp::CDPDebugAPI &debugAPI) {
  using facebook::hermes::cdp::ConsoleAPIType;

  static const std::unordered_map<std::string, ConsoleAPIType> typesByName = {
      {"log", ConsoleAPIType::kLog},
      {"debug", ConsoleAPIType::kDebug},
      {"info", ConsoleAPIType::kInfo},
      {"error", ConsoleAPIType::kError},
      {"warning", ConsoleAPIType::kWarning},
      {"dir", ConsoleAPIType::kDir},
      {"table", ConsoleAPIType::kTable},
      {"trace", ConsoleAPIType::kTrace},
      {"startGroup", ConsoleAPIType::kStartGroup},
      {"startGroupCollapsed", ConsoleAPIType::kStartGroupCollapsed},
      {"endGroup", ConsoleAPIType::kEndGroup},
      {"clear", ConsoleAPIType::kClear},
      {"assert", ConsoleAPIType::kAssert},
  };
  auto report = [&hermes, &debugAPI](jsi::Runtime &runtime, const jsi::Value &, const jsi::Value *arguments, size_t count) {
    if (count == 0) return jsi::Value::undefined();

    auto type = typesByName.find(arguments[0].asString(runtime).utf8(runtime));
    if (type == typesByName.end()) return jsi::Value::undefined();

    double timestamp = std::chrono::duration<double, std::milli>(
        std::chrono::system_clock::now().time_since_epoch()).count();
    std::vector<jsi::Value> values;

    for (size_t index = 1; index < count; index++) values.emplace_back(runtime, arguments[index]);

    debugAPI.addConsoleMessage(facebook::hermes::cdp::ConsoleMessage(
        timestamp, type->second, std::move(values), hermes.getDebugger().captureStackTrace()));

    return jsi::Value::undefined();
  };

  hermes.global().setProperty(
      hermes,
      "__nativueDebuggerConsole",
      jsi::Function::createFromHostFunction(
          hermes, jsi::PropNameID::forAscii(hermes, "__nativueDebuggerConsole"), 1, report));
}

}  // namespace
#endif

@implementation NativueJavaScriptRuntime {
  std::unique_ptr<facebook::hermes::HermesRuntime> _hermes;
  void (^_onError)(NSString *, NSString *);
#ifdef HERMES_ENABLE_DEBUGGER
  std::unique_ptr<facebook::hermes::cdp::CDPDebugAPI> _debugAPI;
  std::unique_ptr<facebook::hermes::cdp::CDPAgent> _agent;
  std::mutex _agentMutex;
  // What the agent runs on the JS queue, from any thread: run by runDebuggerTasks.
  std::deque<facebook::hermes::debugger::RuntimeTask> _debuggerTasks;
  std::mutex _debuggerTasksMutex;
#endif
}

- (instancetype)initWithFunctions:(NSDictionary<NSString *, id> *)functions
                          onError:(void (^)(NSString *, NSString *))onError {
  self = [super init];
  if (self == nil) return nil;

  // Off by default: a let in a loop would be one variable for every iteration, so callbacks made
  // in the loop would all see its last value. Bytecode gets the same from hermesc's -Xes6-block-scoping.
  auto config = ::hermes::vm::RuntimeConfig::Builder().withMicrotaskQueue(true).withES6BlockScoping(true).build();
  _hermes = facebook::hermes::makeHermesRuntime(config);
  _onError = onError;
  [self installNativeModule:functions];
#ifdef HERMES_ENABLE_DEBUGGER
  // Before the bundle runs, so DevTools attached later still finds its scripts.
  _debugAPI = facebook::hermes::cdp::CDPDebugAPI::create(*_hermes);
  installDebuggerConsole(*_hermes, *_debugAPI);
#endif

  return self;
}

#ifdef HERMES_ENABLE_DEBUGGER
// The agent and its API go before the runtime they use, and the tasks the agent queued as it went run
// first, as it expects.
- (void)dealloc {
  {
    std::lock_guard lock(_agentMutex);
    _agent.reset();
  }
  [self runDebuggerTasks];
  _debugAPI.reset();
  _hermes.reset();
}
#endif

+ (void)discardDebuggerState:(void *)state {
#ifdef HERMES_ENABLE_DEBUGGER
  delete static_cast<facebook::hermes::cdp::State *>(state);
#endif
}

- (void)startDebuggerWithState:(void *)state enableRuntime:(BOOL)enableRuntime enableDebugger:(BOOL)enableDebugger {
#ifdef HERMES_ENABLE_DEBUGGER
  using facebook::hermes::cdp::CDPAgent;
  using facebook::hermes::cdp::State;

  std::unique_ptr<State> keptState(static_cast<State *>(state));
  __weak NativueJavaScriptRuntime *weakSelf = self;
  auto enqueueRuntimeTask = [weakSelf](facebook::hermes::debugger::RuntimeTask task) {
    NativueJavaScriptRuntime *runtime = weakSelf;
    if (runtime == nil) return;

    {
      std::lock_guard lock(runtime->_debuggerTasksMutex);
      runtime->_debuggerTasks.push_back(std::move(task));
    }
    if (runtime.onDebuggerTasks) runtime.onDebuggerTasks();
  };
  auto sendMessage = [weakSelf](const std::string &message) {
    NativueJavaScriptRuntime *runtime = weakSelf;
    NSString *text = [[NSString alloc] initWithBytes:message.data() length:message.size() encoding:NSUTF8StringEncoding];

    if (runtime.onDebuggerMessage && text) runtime.onDebuggerMessage(text);
  };

  std::lock_guard lock(_agentMutex);
  _agent = CDPAgent::create(1, *_debugAPI, enqueueRuntimeTask, sendMessage, keptState ? std::move(*keptState) : State());
  if (enableRuntime) _agent->enableRuntimeDomain();
  if (enableDebugger) _agent->enableDebuggerDomain();
#endif
}

- (void *)stopDebuggerKeepingState:(BOOL)keepsState {
#ifdef HERMES_ENABLE_DEBUGGER
  std::lock_guard lock(_agentMutex);
  if (!_agent) return nullptr;

  auto state = keepsState ? new facebook::hermes::cdp::State(_agent->getState()) : nullptr;
  _agent.reset();

  return state;
#else
  return nullptr;
#endif
}

- (void)handleDebuggerMessage:(NSString *)message {
#ifdef HERMES_ENABLE_DEBUGGER
  std::lock_guard lock(_agentMutex);
  if (_agent) _agent->handleCommand(toStdString(message));
#endif
}

- (void)runDebuggerTasks {
#ifdef HERMES_ENABLE_DEBUGGER
  std::deque<facebook::hermes::debugger::RuntimeTask> tasks;
  {
    std::lock_guard lock(_debuggerTasksMutex);
    tasks.swap(_debuggerTasks);
  }
  for (auto &task : tasks) task(*_hermes);
#endif
}

- (void)installNativeModule:(NSDictionary<NSString *, id> *)functions {
  jsi::Runtime &runtime = *_hermes;
  jsi::Object nativeModule(runtime);

  for (NSString *name in functions) {
    NativueNativeFunction function = functions[name];
    auto call = [function](jsi::Runtime &runtime, const jsi::Value &, const jsi::Value *arguments, size_t count) {
      NSMutableArray *objectiveCArguments = [NSMutableArray arrayWithCapacity:count];
      for (size_t position = 0; position < count; position++) {
        [objectiveCArguments addObject:toObjectiveC(runtime, arguments[position])];
      }

      return toJavaScript(runtime, function(objectiveCArguments));
    };

    std::string functionName = toStdString(name);
    nativeModule.setProperty(
        runtime,
        functionName.c_str(),
        jsi::Function::createFromHostFunction(runtime, jsi::PropNameID::forUtf8(runtime, functionName), 0, call));
  }

  runtime.global().setProperty(runtime, "__native", nativeModule);

  NativueNativeFunction releaseBlob = functions[@"blobRelease"];
  if (releaseBlob) installBlobCollector(runtime, releaseBlob);
}

- (void)evaluate:(NSData *)bundle sourceURL:(NSString *)sourceURL {
  auto buffer = std::make_shared<DataBuffer>(bundle);
  std::string url = toStdString(sourceURL);

  [self runReportingErrors:[&] { _hermes->evaluateJavaScript(buffer, url); }];
}

- (void)call:(NSString *)functionName arguments:(NSArray *)arguments {
  jsi::Runtime &runtime = *_hermes;
  std::string name = toStdString(functionName);

  [self runReportingErrors:[&] {
    jsi::Value function = runtime.global().getProperty(runtime, name.c_str());
    if (!function.isObject() || !function.getObject(runtime).isFunction(runtime)) return;

    std::vector<jsi::Value> values;
    for (id argument in arguments) values.push_back(toJavaScript(runtime, argument));

    function.getObject(runtime).getFunction(runtime).call(
        runtime, static_cast<const jsi::Value *>(values.data()), values.size());
  }];
}

// Runs `work` and the promise jobs it queued, reporting errors instead of throwing them. A failing job
// doesn't stop the others.
- (void)runReportingErrors:(const std::function<void()> &)work {
  auto attempt = [self](const std::function<void()> &step) {
    try {
      step();
      return true;
    } catch (const jsi::JSError &error) {
      _onError(toObjectiveCString(error.getMessage()), toObjectiveCString(error.getStack()));
    } catch (const std::exception &error) {
      _onError(toObjectiveCString(error.what()), @"");
    }

    return false;
  };

  attempt(work);
  while (!attempt([self] { _hermes->drainMicrotasks(); })) {
  }
}

@end
