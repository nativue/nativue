#if DEBUG
import Foundation
import JavaScriptRuntime

/// Development builds: the app's end of the dev server's inspector (`/inspector/device`), which relays
/// Chrome DevTools' messages to Hermes's debugger agent (JavaScriptRuntime.mm) and back. The agent runs
/// while a DevTools is attached; a reload's new runtime gets one with the old one's breakpoints.
final class Debugger {
    private let lock = NSLock()
    /// Only the socket's: the agent sends from inside handleDebuggerMessage, which runs under `lock`.
    private let socketLock = NSLock()
    /// Runs on the JS queue, applying the native operations it produced.
    private let runOnJavaScriptQueue: (@escaping () -> Void) -> Void
    private var socket: URLSessionWebSocketTask?
    private var runtime: JavaScriptRuntime?
    private var isAttached = false
    // The domains DevTools enabled: a new runtime's agent enables them without its commands.
    private var enablesRuntime = false
    private var enablesDebugger = false
    /// DevTools' messages while no runtime is attached (a reload): the next one answers them.
    private var waitingMessages: [String] = []

    init(runOnJavaScriptQueue: @escaping (@escaping () -> Void) -> Void) {
        self.runOnJavaScriptQueue = runOnJavaScriptQueue
    }

    /// A new runtime, before its bundle runs; the previous one was detached.
    func attach(_ runtime: JavaScriptRuntime, keptState: UnsafeMutableRawPointer?) {
        runtime.onDebuggerMessage = { [weak self] message in self?.send(message) }
        runtime.onDebuggerTasks = { [weak self, weak runtime] in
            self?.runOnJavaScriptQueue { runtime?.runDebuggerTasks() }
        }

        lock.withLock {
            self.runtime = runtime
            if socketLock.withLock({ socket }) == nil { connect() }
            guard isAttached else { return JavaScriptRuntime.discardDebuggerState(keptState) }

            // DevTools drops the old runtime's scripts, then gets the new one's.
            send(#"{"method":"Runtime.executionContextsCleared","params":{}}"#)
            runtime.startDebugger(withState: keptState, enableRuntime: enablesRuntime, enableDebugger: enablesDebugger)
            waitingMessages.forEach(runtime.handleDebuggerMessage)
            waitingMessages = []
        }
    }

    /// Before the runtime goes: what to keep for the next one (its breakpoints).
    func detach(_ runtime: JavaScriptRuntime) -> UnsafeMutableRawPointer? {
        lock.withLock {
            guard self.runtime === runtime else { return nil }

            self.runtime = nil

            return runtime.stopDebugger(keepingState: isAttached)
        }
    }

    /// From any thread: the agent's messages come from the JS queue and the socket's.
    private func send(_ message: String) {
        socketLock.withLock { socket }?.send(.string(message)) { _ in }
    }

    private func connect() {
        let info = Bundle.main.infoDictionary ?? [:]
        let appName = info["CFBundleDisplayName"] as? String ?? info["CFBundleName"] as? String ?? "App"
        var components = URLComponents(url: Bridge.devServerURL, resolvingAgainstBaseURL: false)!

        components.scheme = "ws"
        components.path = "/inspector/device"
        components.queryItems = [
            URLQueryItem(name: "name", value: "\(appName) (iOS)"),
            URLQueryItem(name: "platform", value: "ios"),
        ]

        let socket = URLSession.shared.webSocketTask(with: components.url!)

        socketLock.withLock { self.socket = socket }
        socket.resume()
        receive(from: socket)
    }

    private func receive(from socket: URLSessionWebSocketTask) {
        socket.receive { [weak self] result in
            guard let self else { return }

            switch result {
            case .success(.string(let text)):
                handle(text)
                receive(from: socket)
            case .success:
                receive(from: socket)
            case .failure:
                disconnected(socket)
            }
        }
    }

    /// `{ event: 'attach' | 'detach' }` when a DevTools comes or goes, `{ event: 'message', message }` from it.
    private func handle(_ text: String) {
        guard
            let envelope = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any],
            let event = envelope["event"] as? String
        else { return }

        lock.withLock {
            switch event {
            case "attach":
                isAttached = true
                runtime?.startDebugger(withState: nil, enableRuntime: false, enableDebugger: false)
            case "detach":
                isAttached = false
                waitingMessages = []
                enablesRuntime = false
                enablesDebugger = false
                _ = runtime?.stopDebugger(keepingState: false)
            case "message":
                guard let message = envelope["message"] as? String else { return }

                if message.contains(#""method":"Runtime.enable""#) { enablesRuntime = true }
                if message.contains(#""method":"Debugger.enable""#) { enablesDebugger = true }
                if let runtime { runtime.handleDebuggerMessage(message) } else { waitingMessages.append(message) }
            default: break
            }
        }
    }

    // The next runtime reconnects: the dev server restarted, or the network dropped.
    private func disconnected(_ socket: URLSessionWebSocketTask) {
        lock.withLock {
            let isCurrent = socketLock.withLock {
                guard self.socket === socket else { return false }

                self.socket = nil

                return true
            }
            guard isCurrent else { return }

            if isAttached { _ = runtime?.stopDebugger(keepingState: false) }
            isAttached = false
            waitingMessages = []
        }
    }
}
#endif
