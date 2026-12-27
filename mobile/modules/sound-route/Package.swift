// swift-tools-version: 6.2
import PackageDescription

// Expo builds this through a symlink next to ExpoModulesCoreHeaders, so the path below is relative to that symlink.
let package = Package(
  name: "sound-route",
  platforms: [.iOS("26.0")],
  products: [.library(name: "SoundRoute", targets: ["SoundRoute"])],
  dependencies: [.package(path: "../ExpoModulesCoreHeaders")],
  targets: [
    .target(
      name: "SoundRoute",
      dependencies: [.product(name: "ExpoModulesCoreHeaders", package: "ExpoModulesCoreHeaders")],
      path: "ios",
      exclude: ["SoundRoute.podspec"]
    )
  ],
  swiftLanguageModes: [.v5]
)
