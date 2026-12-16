#if HUNGRY_PERF_QA

#import <Foundation/Foundation.h>
#import <React/RCTHermesInstanceFactory.h>
#import <react/runtime/JSRuntimeFactory.h>
#import "Hungry-Bridging-Header.h"

#include <cstdlib>
#include <string_view>
#include <sys/sysctl.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

namespace {

double timeMs() {
  return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e6;
}

const double nativeEntryMs = timeMs();

NSString *runID() {
  static NSString *value = ^{
    const char *raw = std::getenv("HUNGRY_PERF_RUN_ID");
    if (!raw) return (NSString *)nil;
    NSString *identifier = [NSString stringWithUTF8String:raw];
    NSCharacterSet *allowed = [NSCharacterSet
        characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"];
    if (identifier.length == 0 || identifier.length > 100 ||
        [identifier rangeOfCharacterFromSet:[allowed invertedSet]].location != NSNotFound) {
      return (NSString *)nil;
    }
    return identifier;
  }();
  return value;
}

bool resetRequested() {
  const char *mode = std::getenv("HUNGRY_PERF_MODE");
  return mode && std::string_view(mode) == "reset-cache";
}

void writeMark(NSString *event, double at, NSDictionary *fields = @{}) {
  NSString *identifier = runID();
  if (!identifier) return;
  static dispatch_queue_t queue = dispatch_queue_create("app.hungry.perf-trace", DISPATCH_QUEUE_SERIAL);
  dispatch_async(queue, ^{
    NSURL *documents = [NSFileManager.defaultManager URLForDirectory:NSDocumentDirectory
        inDomain:NSUserDomainMask appropriateForURL:nil create:NO error:nil];
    NSURL *file = [documents URLByAppendingPathComponent:[identifier stringByAppendingString:@".hungry-perf.jsonl"]];
    if (!file) return;
    if (![NSFileManager.defaultManager fileExistsAtPath:file.path]) {
      [NSFileManager.defaultManager createFileAtPath:file.path contents:nil attributes:nil];
    }
    NSFileHandle *handle = [NSFileHandle fileHandleForWritingToURL:file error:nil];
    if (!handle) return;
    NSData *data = [NSJSONSerialization dataWithJSONObject:@{
      @"trial": identifier, @"pid": @(getpid()), @"event": event, @"at_ms": @(at), @"fields": fields
    } options:NSJSONWritingFragmentsAllowed error:nil];
    if (data) {
      NSMutableData *line = [data mutableCopy];
      [line appendBytes:"\n" length:1];
      [handle seekToEndReturningOffset:NULL error:nil];
      [handle writeData:line error:nil];
    }
    [handle closeAndReturnError:nil];
  });
}

// Darwin can deny process metadata on a device. Keep that omission distinct from native entry.
void writeProcessStart() {
  struct kinfo_proc process {};
  size_t length = sizeof(process);
  int query[] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()};
  if (sysctl(query, 4, &process, &length, nullptr, 0) != 0 || length != sizeof(process)) return;
  struct timeval wall {};
  const double before = timeMs();
  if (gettimeofday(&wall, nullptr) != 0) return;
  const double after = timeMs();
  const timeval start = process.kp_proc.p_starttime;
  if (!start.tv_sec) return;
  const double age = (wall.tv_sec - start.tv_sec) * 1000.0 + (wall.tv_usec - start.tv_usec) / 1000.0;
  const double at = (before + after) / 2 - age;
  if (age < 0 || at > nativeEntryMs) return;
  writeMark(@"native_process_start", at, @{
    @"source": @"kern_proc_pid", @"clock_conversion_interval_ms": @(after - before)
  });
}

class PerfRuntimeFactory final : public facebook::react::JSRuntimeFactory {
 public:
  explicit PerfRuntimeFactory(facebook::react::JSRuntimeFactory *inner) : inner_(inner) {}

  std::unique_ptr<facebook::react::JSRuntime> createJSRuntime(
      std::shared_ptr<facebook::react::MessageQueueThread> thread) noexcept override {
    writeMark(@"hermes_runtime_start", timeMs());
    auto runtime = inner_->createJSRuntime(std::move(thread));
    writeMark(@"hermes_runtime_ready", timeMs());
    if (!runtime) return runtime;
    auto &js = runtime->getRuntime();
    namespace jsi = facebook::jsi;
    const char *name = "__hungryPerfEmit";
    js.global().setProperty(js, name, jsi::Function::createFromHostFunction(
        js, jsi::PropNameID::forAscii(js, name), 2,
        [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
          const double at = timeMs();
          if (count < 2 || !args[0].isString() || !args[1].isString()) return jsi::Value::undefined();
          NSString *event = @(args[0].asString(rt).utf8(rt).c_str());
          std::string payload = args[1].asString(rt).utf8(rt);
          if (event.length > 100 || payload.size() > 2048) return jsi::Value::undefined();
          NSData *data = [NSData dataWithBytes:payload.data() length:payload.size()];
          id fields = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
          if ([fields isKindOfClass:NSDictionary.class]) writeMark(event, at, fields);
          return jsi::Value::undefined();
        }));
    js.global().setProperty(js, "__hungryPerfResetRequested", resetRequested());
    const char *images = std::getenv("HUNGRY_PERF_APPROVED_IMAGES");
    if (images && std::string_view(images).size() <= 2048) {
      js.global().setProperty(js, "__hungryPerfApprovedImages", jsi::String::createFromUtf8(js, images));
    }
    const char *qaEmail = std::getenv("HUNGRY_PERF_QA_EMAIL");
    const char *qaPassword = std::getenv("HUNGRY_PERF_QA_PASSWORD");
    if (qaEmail && qaPassword && std::string_view(qaEmail).size() <= 256 && std::string_view(qaPassword).size() <= 256) {
      js.global().setProperty(js, "__hungryPerfQaEmail", jsi::String::createFromUtf8(js, qaEmail));
      js.global().setProperty(js, "__hungryPerfQaPassword", jsi::String::createFromUtf8(js, qaPassword));
    }
    return runtime;
  }

 private:
  std::unique_ptr<facebook::react::JSRuntimeFactory> inner_;
};

} // namespace

JSRuntimeFactoryRef HungryPerfCreateRuntimeFactory(void) {
  JSRuntimeFactoryRef inner = jsrt_create_hermes_factory();
  if (!runID() || !inner) return inner;
  writeProcessStart();
  writeMark(@"native_entry", nativeEntryMs);
  return new PerfRuntimeFactory(static_cast<facebook::react::JSRuntimeFactory *>(inner));
}

void HungryPerfDidBecomeActive(void) {
  writeMark(@"native_scene_active", timeMs());
}

void HungryPerfDidEnterBackground(void) {
  writeMark(@"native_scene_background", timeMs());
}

#endif
