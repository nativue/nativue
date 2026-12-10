// swift-tools-version: 5.9
import PackageDescription

// The native side of nativue, consumed by the app's Xcode project as a local package.
let package = Package(
    name: "Nativue",
    platforms: [.iOS("15.1")],
    products: [.library(name: "Nativue", targets: ["Nativue"])],
    dependencies: [.package(url: "https://github.com/facebook/yoga.git", .upToNextMinor(from: "3.2.2"))],
    targets: [
        .target(
            name: "Nativue",
            dependencies: ["JavaScriptRuntime", .product(name: "yoga", package: "yoga")],
            path: "ios",
            exclude: ["JavaScriptRuntime"]
        ),
        // Hermes itself isn't a dependency here: the app's Xcode project links and embeds it
        // (cli/hermes-ios.mjs), its debug build in Debug, which has Chrome DevTools' agent, and its
        // release build otherwise. A binary target can't change with the configuration.
        .target(
            name: "JavaScriptRuntime",
            path: "ios/JavaScriptRuntime",
            exclude: ["vendor/hermes/LICENSE"],
            cxxSettings: [
                .headerSearchPath("vendor"),
                .headerSearchPath("../../android/src/main/cpp/jsi"),
                .define("HERMES_ENABLE_DEBUGGER", .when(configuration: .debug)),
            ]
        ),
    ],
    cxxLanguageStandard: .cxx20
)
