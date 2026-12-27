// swift-tools-version: 6.2
import PackageDescription

// Expo builds this through a symlink next to ExpoModulesCoreHeaders, so the path below is relative to that symlink.
let package = Package(
  name: "airpods-motion",
  platforms: [.iOS("26.0")],
  products: [.library(name: "AirPodsMotion", targets: ["AirPodsMotion"])],
  dependencies: [.package(path: "../ExpoModulesCoreHeaders")],
  targets: [
    .target(
      name: "AirPodsMotion",
      dependencies: [.product(name: "ExpoModulesCoreHeaders", package: "ExpoModulesCoreHeaders")],
      path: "ios",
      exclude: ["AirPodsMotion.podspec"]
    )
  ],
  swiftLanguageModes: [.v5]
)
