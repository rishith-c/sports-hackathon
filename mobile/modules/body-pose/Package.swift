// swift-tools-version: 6.2
import PackageDescription

// Expo builds this through a symlink next to ExpoModulesCoreHeaders, so the path below is relative to that symlink.
let package = Package(
  name: "body-pose",
  platforms: [.iOS("26.0")],
  products: [.library(name: "BodyPose", targets: ["BodyPose"])],
  dependencies: [.package(path: "../ExpoModulesCoreHeaders")],
  targets: [
    .target(
      name: "BodyPose",
      dependencies: [.product(name: "ExpoModulesCoreHeaders", package: "ExpoModulesCoreHeaders")],
      path: "ios",
      exclude: ["BodyPose.podspec"]
    )
  ],
  swiftLanguageModes: [.v5]
)
