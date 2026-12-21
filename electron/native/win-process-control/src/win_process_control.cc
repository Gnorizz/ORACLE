#include <node_api.h>

#include <climits>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <cwctype>
#include <new>
#include <string>
#include <vector>

#ifdef _WIN32
#include <windows.h>
#endif

namespace {

constexpr uint32_t kMaxPathCodeUnits = 32768U;
constexpr uint32_t kMaxForceWaitMs = 5000U;
constexpr uint32_t kMaxGracefulTotalMs = 8000U;
constexpr uint32_t kMaxGracefulPerWindowMs = 2000U;
constexpr uint32_t kMaxGracefulExitConfirmMs = 1500U;

// Creation-time tolerance retained at 1000 ms pending live Windows measurements of
// CIM/WMI Win32_Process.CreationDate rounding vs Win32 GetProcessTimes (FILETIME).
// FILETIME counts 100-ns ticks since 1601-01-01 UTC; integer division by 10,000 truncates
// sub-millisecond precision to align with JS Date.parse() millisecond timestamps.
constexpr uint32_t kDefaultCreationTimeToleranceMs = 1000U;

struct TerminationInput {
  uint32_t pid = 0;
  std::string mode;
  double expectedStartTimeMs = 0.0;
  bool hasExpectedExecutablePath = false;
  std::wstring expectedExecutablePath;
  uint32_t timeoutMs = kMaxGracefulTotalMs;
  uint32_t creationTimeToleranceMs = kDefaultCreationTimeToleranceMs;
};

struct TerminationOutput {
  bool ok = false;
  std::string code;
  std::string message;
  bool verified = false;
  bool handlePinned = false;
  std::string executablePath;
  double actualStartTimeMs = -1.0;
  uint32_t closedWindowCount = 0;
  uint32_t win32Error = 0;
};

struct AsyncTerminateWork {
  napi_async_work work = nullptr;
  napi_deferred deferred = nullptr;
  TerminationInput input;
  TerminationOutput output;
};

bool HasPendingException(napi_env env) {
  bool pending = false;
  if (napi_is_exception_pending(env, &pending) != napi_ok) {
    return true;
  }
  return pending;
}

void ThrowTypeErrorSafe(napi_env env, const char* message) {
  if (!HasPendingException(env)) {
    napi_throw_type_error(env, nullptr, message);
  }
}

bool SetBoolProp(napi_env env, napi_value obj, const char* name, bool value) {
  napi_value val = nullptr;
  if (napi_get_boolean(env, value, &val) != napi_ok) return false;
  return napi_set_named_property(env, obj, name, val) == napi_ok;
}

bool SetStringProp(napi_env env, napi_value obj, const char* name, const std::string& value) {
  napi_value val = nullptr;
  if (napi_create_string_utf8(env, value.c_str(), value.size(), &val) != napi_ok) return false;
  return napi_set_named_property(env, obj, name, val) == napi_ok;
}

bool SetNullProp(napi_env env, napi_value obj, const char* name) {
  napi_value val = nullptr;
  if (napi_get_null(env, &val) != napi_ok) return false;
  return napi_set_named_property(env, obj, name, val) == napi_ok;
}

bool SetDoubleProp(napi_env env, napi_value obj, const char* name, double value) {
  napi_value val = nullptr;
  if (napi_create_double(env, value, &val) != napi_ok) return false;
  return napi_set_named_property(env, obj, name, val) == napi_ok;
}

bool SetUint32Prop(napi_env env, napi_value obj, const char* name, uint32_t value) {
  napi_value val = nullptr;
  if (napi_create_uint32(env, value, &val) != napi_ok) return false;
  return napi_set_named_property(env, obj, name, val) == napi_ok;
}

bool CreateResultObjectSafe(napi_env env, const TerminationOutput& out, napi_value* outObj) {
  if (!outObj) return false;
  napi_value obj = nullptr;
  if (napi_create_object(env, &obj) != napi_ok) return false;

  if (!SetBoolProp(env, obj, "ok", out.ok)) return false;
  if (!SetStringProp(env, obj, "code", out.code)) return false;
  if (!SetStringProp(env, obj, "message", out.message)) return false;
  if (!SetBoolProp(env, obj, "verified", out.verified)) return false;
  if (!SetBoolProp(env, obj, "handlePinned", out.handlePinned)) return false;

  if (!out.executablePath.empty()) {
    if (!SetStringProp(env, obj, "executablePath", out.executablePath)) return false;
  } else {
    if (!SetNullProp(env, obj, "executablePath")) return false;
  }

  if (out.actualStartTimeMs >= 0.0 && std::isfinite(out.actualStartTimeMs)) {
    if (!SetDoubleProp(env, obj, "actualStartTimeMs", out.actualStartTimeMs)) return false;
  } else {
    if (!SetNullProp(env, obj, "actualStartTimeMs")) return false;
  }

  if (!SetUint32Prop(env, obj, "closedWindowCount", out.closedWindowCount)) return false;
  if (!SetUint32Prop(env, obj, "win32Error", out.win32Error)) return false;

  *outObj = obj;
  return true;
}

bool GetNamedPropertySafe(napi_env env, napi_value obj, const char* name, napi_value* out) {
  bool hasProp = false;
  if (napi_has_named_property(env, obj, name, &hasProp) != napi_ok || !hasProp) {
    return false;
  }
  return napi_get_named_property(env, obj, name, out) == napi_ok;
}

bool ReadUtf8String(napi_env env, napi_value val, size_t maxLen, std::string* out) {
  napi_valuetype type = napi_undefined;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_string) {
    return false;
  }
  size_t len = 0;
  if (napi_get_value_string_utf8(env, val, nullptr, 0, &len) != napi_ok || len > maxLen) {
    return false;
  }
  std::string buf(len + 1, '\0');
  size_t copied = 0;
  if (napi_get_value_string_utf8(env, val, &buf[0], buf.size(), &copied) != napi_ok) {
    return false;
  }
  buf.resize(copied);
  *out = std::move(buf);
  return true;
}

bool ReadUtf16String(napi_env env, napi_value val, size_t maxCodeUnits, std::wstring* out) {
  napi_valuetype type = napi_undefined;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_string) {
    return false;
  }
  size_t len = 0;
  if (napi_get_value_string_utf16(env, val, nullptr, 0, &len) != napi_ok || len > maxCodeUnits) {
    return false;
  }
  std::vector<char16_t> buf(len + 1, u'\0');
  size_t copied = 0;
  if (napi_get_value_string_utf16(env, val, buf.data(), buf.size(), &copied) != napi_ok) {
    return false;
  }
  std::wstring result;
  result.reserve(copied);
  for (size_t i = 0; i < copied; ++i) {
    result.push_back(static_cast<wchar_t>(buf[i]));
  }
  *out = std::move(result);
  return true;
}

void RejectDeferredSafe(napi_env env, napi_deferred deferred, const char* message) {
  if (HasPendingException(env)) {
    napi_value exc = nullptr;
    if (napi_get_and_clear_last_exception(env, &exc) == napi_ok && exc != nullptr) {
      napi_reject_deferred(env, deferred, exc);
      return;
    }
  }
  napi_value msg = nullptr;
  napi_value err = nullptr;
  if (napi_create_string_utf8(env, message, NAPI_AUTO_LENGTH, &msg) == napi_ok &&
      napi_create_error(env, nullptr, msg, &err) == napi_ok) {
    napi_reject_deferred(env, deferred, err);
  }
}

#ifdef _WIN32

class ScopedHandle {
 public:
  explicit ScopedHandle(HANDLE handle = nullptr) : handle_(handle) {}
  ~ScopedHandle() { Reset(); }

  ScopedHandle(const ScopedHandle&) = delete;
  ScopedHandle& operator=(const ScopedHandle&) = delete;

  HANDLE get() const { return handle_; }
  bool valid() const { return handle_ != nullptr && handle_ != INVALID_HANDLE_VALUE; }

  void Reset(HANDLE next = nullptr) {
    if (valid()) {
      CloseHandle(handle_);
    }
    handle_ = next;
  }

 private:
  HANDLE handle_ = nullptr;
};

bool WideToUtf8(const std::wstring& wide, std::string* out) {
  if (!out) return false;
  out->clear();
  if (wide.empty()) return true;
  if (wide.size() > static_cast<size_t>(INT_MAX)) return false;

  const int wideLen = static_cast<int>(wide.size());
  const int needed = WideCharToMultiByte(
      CP_UTF8, 0, wide.c_str(), wideLen, nullptr, 0, nullptr, nullptr);
  if (needed <= 0) {
    return false;
  }

  std::string buffer(static_cast<size_t>(needed), '\0');
  const int written = WideCharToMultiByte(
      CP_UTF8, 0, wide.c_str(), wideLen, &buffer[0], needed, nullptr, nullptr);
  if (written <= 0) {
    return false;
  }
  buffer.resize(static_cast<size_t>(written));
  *out = std::move(buffer);
  return true;
}

bool StartsWithOrdinalIgnoreCase(const std::wstring& value, const wchar_t* prefix) {
  const size_t prefixLen = std::wcslen(prefix);
  if (value.size() < prefixLen || prefixLen > static_cast<size_t>(INT_MAX)) {
    return false;
  }
  return CompareStringOrdinal(
             value.c_str(),
             static_cast<int>(prefixLen),
             prefix,
             static_cast<int>(prefixLen),
             TRUE) == CSTR_EQUAL;
}

std::wstring NormalizeWindowsPath(const std::wstring& input) {
  size_t start = 0;
  size_t end = input.size();
  while (start < end && std::iswspace(input[start])) ++start;
  while (end > start && std::iswspace(input[end - 1])) --end;
  if (start >= end) return std::wstring();

  std::wstring working = input.substr(start, end - start);
  for (wchar_t& ch : working) {
    if (ch == L'/') ch = L'\\';
  }

  // Strip Windows extended-length prefixes (\\?\UNC\ -> \\, \\?\ -> empty).
  if (StartsWithOrdinalIgnoreCase(working, L"\\\\?\\UNC\\")) {
    working = L"\\\\" + working.substr(8);
  } else if (working.size() > 4 && working.compare(0, 4, L"\\\\?\\") == 0) {
    working = working.substr(4);
  }

  const bool isUnc = (working.size() >= 2 && working[0] == L'\\' && working[1] == L'\\');

  std::wstring collapsed;
  collapsed.reserve(working.size());
  bool prevSlash = false;
  for (wchar_t ch : working) {
    if (ch == L'\\') {
      if (!prevSlash) {
        collapsed.push_back(ch);
        prevSlash = true;
      }
    } else {
      collapsed.push_back(ch);
      prevSlash = false;
    }
  }

  if (isUnc) {
    collapsed.insert(collapsed.begin(), L'\\');
  }

  // Preserve root trailing slash (e.g. C:\ or \\), remove trailing slash on subdirectories.
  const bool isDriveRoot =
      (collapsed.size() == 3 && collapsed[1] == L':' && collapsed[2] == L'\\');
  if (!isDriveRoot && collapsed.size() > 2 && collapsed.back() == L'\\') {
    collapsed.pop_back();
  }
  return collapsed;
}

bool PathsEqualOrdinal(const std::wstring& a, const std::wstring& b) {
  if (a.empty() || b.empty()) return false;
  if (a.size() > static_cast<size_t>(INT_MAX) || b.size() > static_cast<size_t>(INT_MAX)) {
    return false;
  }
  return CompareStringOrdinal(
             a.c_str(),
             static_cast<int>(a.size()),
             b.c_str(),
             static_cast<int>(b.size()),
             TRUE) == CSTR_EQUAL;
}

double FileTimeToUnixMs(const FILETIME& ft) {
  ULARGE_INTEGER uli{};
  uli.LowPart = ft.dwLowDateTime;
  uli.HighPart = ft.dwHighDateTime;
  constexpr uint64_t kEpochDiff100Ns = 116444736000000000ULL;
  if (uli.QuadPart < kEpochDiff100Ns) {
    return -1.0;
  }
  const uint64_t unix100Ns = uli.QuadPart - kEpochDiff100Ns;
  return static_cast<double>(unix100Ns / 10000ULL);
}

bool QueryProcessImagePath(HANDLE hProcess, std::wstring* outPath, DWORD* outErr) {
  if (!outPath) return false;
  DWORD capacity = 1024U;
  std::vector<wchar_t> buffer(capacity, L'\0');

  while (true) {
    DWORD size = capacity;
    SetLastError(0);
    if (QueryFullProcessImageNameW(hProcess, 0, buffer.data(), &size)) {
      outPath->assign(buffer.data(), size);
      return true;
    }

    const DWORD err = GetLastError();
    if (err == ERROR_INSUFFICIENT_BUFFER && capacity < kMaxPathCodeUnits) {
      const DWORD nextCapacity =
          (capacity > kMaxPathCodeUnits / 2U) ? kMaxPathCodeUnits : capacity * 2U;
      if (nextCapacity <= capacity) {
        if (outErr) *outErr = err;
        return false;
      }
      capacity = nextCapacity;
      buffer.assign(capacity, L'\0');
      continue;
    }

    if (outErr) *outErr = err;
    return false;
  }
}

struct WindowEnumContext {
  DWORD targetPid = 0;
  std::vector<HWND> windows;
};

BOOL CALLBACK EnumTopLevelWindowsProc(HWND hwnd, LPARAM lParam) {
  auto* ctx = reinterpret_cast<WindowEnumContext*>(lParam);
  if (!ctx || ctx->targetPid == 0) {
    return FALSE;
  }
  if (!IsWindow(hwnd) || !IsWindowVisible(hwnd)) {
    return TRUE;
  }
  if (GetWindow(hwnd, GW_OWNER) != nullptr) {
    return TRUE;
  }
  DWORD winPid = 0;
  const DWORD threadId = GetWindowThreadProcessId(hwnd, &winPid);
  if (threadId == 0 || winPid == 0) {
    return TRUE;
  }
  if (winPid == ctx->targetPid) {
    ctx->windows.push_back(hwnd);
  }
  return TRUE;
}

bool IsProcessAlreadySignaled(HANDLE hProcess) {
  return WaitForSingleObject(hProcess, 0) == WAIT_OBJECT_0;
}

TerminationOutput ExecuteHandlePinnedTermination(const TerminationInput& input) {
  TerminationOutput out;
  const bool isForce = (input.mode == "force");
  const DWORD pid = static_cast<DWORD>(input.pid);

  if (pid == 0 || pid == 4) {
    out.code = "EXEC_FAILED";
    out.message = "Refusing to open or control protected Windows kernel PID 0 or 4.";
    return out;
  }

  if (!input.hasExpectedExecutablePath || input.expectedExecutablePath.empty()) {
    out.code = "IDENTITY_MISMATCH";
    out.message =
        "Expected executable image path is missing; refusing handle-pinned termination because executable identity cannot be verified.";
    return out;
  }

  // Open the target process directly by PID and pin the OS kernel handle for the
  // entire verification + termination workflow. Never close and reopen by PID.
  const DWORD desiredAccess = isForce
      ? (PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE)
      : (PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE);

  SetLastError(0);
  ScopedHandle hProcess(OpenProcess(desiredAccess, FALSE, pid));
  if (!hProcess.valid()) {
    const DWORD err = GetLastError();
    out.win32Error = err;
    if (err == ERROR_ACCESS_DENIED) {
      out.code = "ACCESS_DENIED";
      out.message =
          "Windows denied handle access to inspect or terminate this process (elevation or PPL protection may apply).";
    } else if (err == ERROR_INVALID_PARAMETER) {
      out.code = "PROCESS_NOT_FOUND";
      out.message = "Target process was not found and may have already exited.";
    } else {
      out.code = "EXEC_FAILED";
      out.message = "OpenProcess failed with Win32 error code " + std::to_string(err) + ".";
    }
    return out;
  }

  out.handlePinned = true;

  if (IsProcessAlreadySignaled(hProcess.get())) {
    out.code = "PROCESS_NOT_FOUND";
    out.message = "Target process had already exited when its handle was opened.";
    return out;
  }

  // Verify process creation time on the pinned handle before taking any action.
  FILETIME ftCreation{};
  FILETIME ftExit{};
  FILETIME ftKernel{};
  FILETIME ftUser{};
  SetLastError(0);
  if (!GetProcessTimes(hProcess.get(), &ftCreation, &ftExit, &ftKernel, &ftUser)) {
    const DWORD err = GetLastError();
    out.win32Error = err;
    out.code = (err == ERROR_ACCESS_DENIED) ? "ACCESS_DENIED" : "REINSPECTION_FAILED";
    out.message =
        "GetProcessTimes failed on the pinned process handle; aborting to prevent PID reuse.";
    return out;
  }

  const double actualStartMs = FileTimeToUnixMs(ftCreation);
  out.actualStartTimeMs = actualStartMs;
  if (actualStartMs < 0.0 || !std::isfinite(actualStartMs)) {
    out.code = "IDENTITY_MISMATCH";
    out.message =
        "Pinned process reported an invalid creation timestamp; aborting termination.";
    return out;
  }

  if (std::fabs(actualStartMs - input.expectedStartTimeMs) >
      static_cast<double>(input.creationTimeToleranceMs)) {
    out.code = "IDENTITY_MISMATCH";
    out.message =
        "Pinned process handle creation time does not match the inspected baseline (possible PID reuse).";
    return out;
  }

  // Verify executable image path on the same pinned handle using ordinal case-insensitive comparison.
  std::wstring actualPath;
  DWORD pathErr = 0;
  const bool hasActualPath = QueryProcessImagePath(hProcess.get(), &actualPath, &pathErr);
  if (!hasActualPath) {
    out.win32Error = pathErr;
    out.code = (pathErr == ERROR_ACCESS_DENIED) ? "ACCESS_DENIED" : "IDENTITY_MISMATCH";
    out.message =
        "QueryFullProcessImageNameW failed on the pinned process handle; cannot confirm executable identity.";
    return out;
  }

  std::string utf8ActualPath;
  if (!WideToUtf8(actualPath, &utf8ActualPath)) {
    out.code = "EXEC_FAILED";
    out.message =
        "Failed to convert the verified executable image path from UTF-16 to UTF-8.";
    return out;
  }
  out.executablePath = std::move(utf8ActualPath);

  const std::wstring normActual = NormalizeWindowsPath(actualPath);
  const std::wstring normExpected = NormalizeWindowsPath(input.expectedExecutablePath);
  if (!PathsEqualOrdinal(normActual, normExpected)) {
    out.code = "IDENTITY_MISMATCH";
    out.message =
        "Pinned process executable image path does not match the verified baseline (possible PID reuse).";
    return out;
  }

  out.verified = true;

  if (isForce) {
    SetLastError(0);
    if (!TerminateProcess(hProcess.get(), 1)) {
      const DWORD err = GetLastError();
      out.win32Error = err;
      if (IsProcessAlreadySignaled(hProcess.get())) {
        out.code = "PROCESS_NOT_FOUND";
        out.message = "Target process exited immediately before TerminateProcess could complete.";
        return out;
      }
      if (err == ERROR_ACCESS_DENIED) {
        out.code = "ACCESS_DENIED";
        out.message = "Windows denied TerminateProcess on the verified handle.";
      } else {
        out.code = "EXEC_FAILED";
        out.message = "TerminateProcess failed on the verified handle (Win32 error " +
                      std::to_string(err) + ").";
      }
      return out;
    }

    const DWORD waitMs = (input.timeoutMs > kMaxForceWaitMs) ? kMaxForceWaitMs : input.timeoutMs;
    SetLastError(0);
    const DWORD waitResult = WaitForSingleObject(hProcess.get(), waitMs);
    if (waitResult == WAIT_OBJECT_0) {
      out.ok = true;
      out.code = "TERMINATED";
      out.message =
          "Forcibly terminated verified process and confirmed exit via its pinned kernel handle.";
      return out;
    }
    if (waitResult == WAIT_TIMEOUT) {
      out.code = "TIMEOUT";
      out.message =
          "TerminateProcess executed on the pinned handle, but process exit was not confirmed before the timeout expired.";
      return out;
    }

    out.win32Error = GetLastError();
    out.code = "EXEC_FAILED";
    out.message =
        "WaitForSingleObject failed while confirming process termination (Win32 error " +
        std::to_string(out.win32Error) + ").";
    return out;
  }

  // Graceful mode: NEVER call TerminateProcess and enforce a total monotonic deadline.
  // Keep hProcess open (holding the kernel reference prevents OS PID recycling) while
  // enumerating visible unowned top-level windows verified to belong to targetPid.
  const ULONGLONG totalBudgetMs =
      (input.timeoutMs > kMaxGracefulTotalMs) ? kMaxGracefulTotalMs : input.timeoutMs;
  const ULONGLONG deadlineTick = GetTickCount64() + totalBudgetMs;

  WindowEnumContext enumCtx;
  enumCtx.targetPid = pid;
  SetLastError(0);
  const BOOL enumOk = EnumWindows(EnumTopLevelWindowsProc, reinterpret_cast<LPARAM>(&enumCtx));
  const DWORD enumErr = enumOk ? 0U : GetLastError();

  if (enumCtx.windows.empty()) {
    if (IsProcessAlreadySignaled(hProcess.get())) {
      out.code = "PROCESS_NOT_FOUND";
      out.message = "Target process exited before a graceful close message could be sent.";
      return out;
    }
    if (!enumOk && enumErr != 0U) {
      out.win32Error = enumErr;
      out.code = (enumErr == ERROR_ACCESS_DENIED) ? "ACCESS_DENIED" : "EXEC_FAILED";
      out.message = "EnumWindows failed while locating target top-level windows (Win32 error " +
                    std::to_string(enumErr) + ").";
      return out;
    }
    out.code = "EXEC_FAILED";
    out.message =
        "No closable top-level window belongs to this verified process; graceful termination cannot proceed without forcing termination.";
    return out;
  }

  uint32_t sentCount = 0;
  uint32_t hungCount = 0;
  uint32_t accessDeniedCount = 0;
  uint32_t otherErrorCount = 0;
  DWORD firstAccessDeniedErr = 0;
  DWORD firstTimeoutErr = 0;
  DWORD firstOtherErr = 0;
  bool deadlineExpired = false;

  for (HWND hwnd : enumCtx.windows) {
    if (IsProcessAlreadySignaled(hProcess.get())) {
      break;
    }

    const ULONGLONG nowTick = GetTickCount64();
    if (nowTick >= deadlineTick) {
      deadlineExpired = true;
      break;
    }
    const ULONGLONG remainingMs = deadlineTick - nowTick;
    const UINT perWindowTimeoutMs = static_cast<UINT>(
        (remainingMs < kMaxGracefulPerWindowMs) ? remainingMs : kMaxGracefulPerWindowMs);

    if (!IsWindow(hwnd)) {
      continue;
    }

    // Re-check HWND PID ownership immediately before SendMessageTimeoutW to narrow window-handle reuse.
    DWORD recheckPid = 0;
    const DWORD recheckThreadId = GetWindowThreadProcessId(hwnd, &recheckPid);
    if (recheckThreadId == 0 || recheckPid == 0 || recheckPid != pid) {
      continue;
    }

    DWORD_PTR msgResult = 0;
    SetLastError(0);
    const LRESULT lr = SendMessageTimeoutW(
        hwnd,
        WM_CLOSE,
        0,
        0,
        SMTO_ABORTIFHUNG | SMTO_NORMAL,
        perWindowTimeoutMs,
        &msgResult);

    if (lr != 0) {
      ++sentCount;
    } else {
      const DWORD err = GetLastError();
      if (err == ERROR_ACCESS_DENIED) {
        if (accessDeniedCount == 0) firstAccessDeniedErr = err;
        ++accessDeniedCount;
      } else if (err == ERROR_TIMEOUT) {
        if (hungCount == 0) firstTimeoutErr = err;
        ++hungCount;
      } else {
        if (otherErrorCount == 0 && err != 0U) firstOtherErr = err;
        ++otherErrorCount;
      }
    }
  }

  out.closedWindowCount = sentCount;

  // Preserve the highest-priority diagnostic error if multiple window attempts failed.
  if (accessDeniedCount > 0) {
    out.win32Error = firstAccessDeniedErr;
  } else if (hungCount > 0) {
    out.win32Error = firstTimeoutErr;
  } else if (otherErrorCount > 0) {
    out.win32Error = firstOtherErr;
  } else if (!enumOk && enumErr != 0U) {
    out.win32Error = enumErr;
  }

  if (sentCount > 0) {
    // Only report TERMINATED if the retained pinned process handle is actually signalled.
    const ULONGLONG nowTick = GetTickCount64();
    const DWORD confirmWaitMs =
        (nowTick < deadlineTick)
            ? static_cast<DWORD>(
                  ((deadlineTick - nowTick) < kMaxGracefulExitConfirmMs)
                      ? (deadlineTick - nowTick)
                      : kMaxGracefulExitConfirmMs)
            : 0U;

    SetLastError(0);
    const DWORD waitResult = WaitForSingleObject(hProcess.get(), confirmWaitMs);
    if (waitResult == WAIT_OBJECT_0) {
      out.ok = true;
      out.code = "TERMINATED";
      out.message = "Delivered WM_CLOSE to " + std::to_string(sentCount) +
                    " verified top-level window(s) and confirmed process exit via the pinned handle.";
      return out;
    }
    if (waitResult == WAIT_TIMEOUT) {
      out.ok = true;
      out.code = "CLOSE_REQUEST_SENT";
      out.message =
          "Delivered WM_CLOSE close request to " + std::to_string(sentCount) +
          " verified top-level window(s), but process exit has not been confirmed (it may be prompting to save work, minimized to tray, or ignoring close).";
      return out;
    }

    out.win32Error = GetLastError();
    out.ok = true;
    out.code = "CLOSE_REQUEST_SENT";
    out.message =
        "Delivered WM_CLOSE close request to " + std::to_string(sentCount) +
        " verified top-level window(s), but confirming process exit failed (Win32 error " +
        std::to_string(out.win32Error) + ").";
    return out;
  }

  if (IsProcessAlreadySignaled(hProcess.get())) {
    out.code = "PROCESS_NOT_FOUND";
    out.message = "Target process exited before WM_CLOSE could be processed.";
    return out;
  }
  if (accessDeniedCount > 0) {
    out.code = "ACCESS_DENIED";
    out.message =
        "Windows UIPI denied delivering WM_CLOSE to the target window (elevated process).";
    return out;
  }
  if (hungCount > 0 || deadlineExpired) {
    out.code = "TIMEOUT";
    out.message =
        "Graceful close request timed out before completing delivery (application may be hung; force termination was NOT invoked).";
    return out;
  }

  out.code = "EXEC_FAILED";
  out.message =
      "Verified top-level windows were no longer valid or declined graceful close delivery.";
  return out;
}

#endif  // _WIN32

void ExecuteTerminateWork(napi_env /*env*/, void* data) {
  auto* work = static_cast<AsyncTerminateWork*>(data);
  if (!work) return;

#ifdef _WIN32
  work->output = ExecuteHandlePinnedTermination(work->input);
#else
  work->output.ok = false;
  work->output.code = "WINDOWS_ONLY";
  work->output.message = "Win32 handle-pinned process control is supported only on Windows.";
#endif
}

void CompleteTerminateWork(napi_env env, napi_status status, void* data) {
  auto* work = static_cast<AsyncTerminateWork*>(data);
  if (!work) return;

  const napi_deferred deferred = work->deferred;
  const napi_async_work handle = work->work;

  TerminationOutput finalOutput = std::move(work->output);
  if (status == napi_cancelled) {
    finalOutput = TerminationOutput{};
    finalOutput.ok = false;
    finalOutput.code = "EXEC_FAILED";
    finalOutput.message =
        "Native process-control work was cancelled before completion (shutdown or cancellation).";
  } else if (status != napi_ok && finalOutput.code.empty()) {
    finalOutput = TerminationOutput{};
    finalOutput.ok = false;
    finalOutput.code = "EXEC_FAILED";
    finalOutput.message = "Native process-control async work completed with an unexpected error.";
  }

  delete work;

  if (handle != nullptr) {
    napi_delete_async_work(env, handle);
  }

  if (deferred == nullptr) {
    return;
  }

  napi_value resultObj = nullptr;
  if (!CreateResultObjectSafe(env, finalOutput, &resultObj)) {
    RejectDeferredSafe(env, deferred, "Failed to construct native process-control result object.");
    return;
  }

  if (napi_resolve_deferred(env, deferred, resultObj) != napi_ok) {
    RejectDeferredSafe(env, deferred, "Failed to resolve native process-control promise.");
  }
}

napi_value TerminateVerifiedProcess(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1] = {nullptr};
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc < 1) {
    ThrowTypeErrorSafe(env, "Expected options object");
    return nullptr;
  }

  napi_valuetype argType = napi_undefined;
  if (napi_typeof(env, args[0], &argType) != napi_ok || argType != napi_object) {
    ThrowTypeErrorSafe(env, "Expected options object");
    return nullptr;
  }

  TerminationInput input;

  napi_value valPid = nullptr;
  double rawPid = -1.0;
  if (!GetNamedPropertySafe(env, args[0], "pid", &valPid) ||
      napi_get_value_double(env, valPid, &rawPid) != napi_ok ||
      !std::isfinite(rawPid) || rawPid <= 0.0 || rawPid == 4.0 || rawPid > 4194304.0 ||
      std::floor(rawPid) != rawPid) {
    ThrowTypeErrorSafe(env, "Invalid pid; must be a positive non-kernel integer");
    return nullptr;
  }
  input.pid = static_cast<uint32_t>(rawPid);

  napi_value valMode = nullptr;
  if (!GetNamedPropertySafe(env, args[0], "mode", &valMode) ||
      !ReadUtf8String(env, valMode, 32, &input.mode) ||
      (input.mode != "graceful" && input.mode != "force")) {
    ThrowTypeErrorSafe(env, "Invalid mode; expected 'graceful' or 'force'");
    return nullptr;
  }

  napi_value valStartMs = nullptr;
  if (!GetNamedPropertySafe(env, args[0], "expectedStartTimeMs", &valStartMs) ||
      napi_get_value_double(env, valStartMs, &input.expectedStartTimeMs) != napi_ok ||
      !std::isfinite(input.expectedStartTimeMs) || input.expectedStartTimeMs <= 0.0) {
    ThrowTypeErrorSafe(env, "Invalid expectedStartTimeMs");
    return nullptr;
  }

  napi_value valExecPath = nullptr;
  if (GetNamedPropertySafe(env, args[0], "expectedExecutablePath", &valExecPath)) {
    napi_valuetype pathType = napi_undefined;
    if (napi_typeof(env, valExecPath, &pathType) != napi_ok) {
      ThrowTypeErrorSafe(env, "Failed to inspect expectedExecutablePath");
      return nullptr;
    }
    if (pathType != napi_null && pathType != napi_undefined) {
      if (!ReadUtf16String(env, valExecPath, kMaxPathCodeUnits, &input.expectedExecutablePath)) {
        ThrowTypeErrorSafe(env, "Invalid expectedExecutablePath");
        return nullptr;
      }
      if (!input.expectedExecutablePath.empty()) {
        input.hasExpectedExecutablePath = true;
      }
    }
  }

  napi_value valTimeout = nullptr;
  if (GetNamedPropertySafe(env, args[0], "timeoutMs", &valTimeout)) {
    double rawTimeout = static_cast<double>(kMaxGracefulTotalMs);
    if (napi_get_value_double(env, valTimeout, &rawTimeout) == napi_ok &&
        std::isfinite(rawTimeout)) {
      if (rawTimeout < 1000.0) rawTimeout = 1000.0;
      if (rawTimeout > 15000.0) rawTimeout = 15000.0;
      input.timeoutMs = static_cast<uint32_t>(rawTimeout);
    }
  }

  napi_value valTol = nullptr;
  if (GetNamedPropertySafe(env, args[0], "creationTimeToleranceMs", &valTol)) {
    double rawTol = static_cast<double>(kDefaultCreationTimeToleranceMs);
    if (napi_get_value_double(env, valTol, &rawTol) == napi_ok &&
        std::isfinite(rawTol)) {
      if (rawTol < 0.0) rawTol = 0.0;
      if (rawTol > 5000.0) rawTol = 5000.0;
      input.creationTimeToleranceMs = static_cast<uint32_t>(rawTol);
    }
  }

  napi_deferred deferred = nullptr;
  napi_value promise = nullptr;
  if (napi_create_promise(env, &deferred, &promise) != napi_ok) {
    if (!HasPendingException(env)) {
      napi_throw_error(env, nullptr, "Failed to create async promise for process control.");
    }
    return nullptr;
  }

  auto* work = new (std::nothrow) AsyncTerminateWork();
  if (!work) {
    RejectDeferredSafe(env, deferred, "Out of memory allocating native process-control work item.");
    return promise;
  }
  work->deferred = deferred;
  work->input = std::move(input);

  napi_value resourceName = nullptr;
  if (napi_create_string_utf8(
          env, "oracle.winProcessControl.terminateVerified", NAPI_AUTO_LENGTH, &resourceName) !=
      napi_ok) {
    delete work;
    RejectDeferredSafe(env, deferred, "Failed to allocate async work resource name.");
    return promise;
  }

  if (napi_create_async_work(
          env,
          nullptr,
          resourceName,
          ExecuteTerminateWork,
          CompleteTerminateWork,
          work,
          &work->work) != napi_ok) {
    delete work;
    RejectDeferredSafe(env, deferred, "Failed to create native process-control async work.");
    return promise;
  }

  if (napi_queue_async_work(env, work->work) != napi_ok) {
    const napi_async_work handle = work->work;
    delete work;
    napi_delete_async_work(env, handle);
    RejectDeferredSafe(env, deferred, "Failed to queue native process-control async work.");
    return promise;
  }

  return promise;
}

napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor desc = {
      "terminateVerifiedProcess",
      nullptr,
      TerminateVerifiedProcess,
      nullptr,
      nullptr,
      nullptr,
      napi_default,
      nullptr,
  };
  if (napi_define_properties(env, exports, 1, &desc) != napi_ok) {
    if (!HasPendingException(env)) {
      napi_throw_error(env, nullptr, "Failed to export terminateVerifiedProcess.");
    }
    return nullptr;
  }
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)

}  // namespace
