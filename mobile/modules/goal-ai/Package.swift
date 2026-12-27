// swift-tools-version: 6.2
import PackageDescription

// Expo builds this through a symlink next to ExpoModulesCoreHeaders, so the path below is relative to that symlink.
let package = Package(
  name: "goal-ai",
  platforms: [.iOS("26.0")],
  products: [.library(name: "GoalAi", targets: ["GoalAi"])],
  dependencies: [.package(path: "../ExpoModulesCoreHeaders")],
  targets: [
    .target(
      name: "GoalAi",
      dependencies: [.product(name: "ExpoModulesCoreHeaders", package: "ExpoModulesCoreHeaders")],
      path: "ios",
      exclude: ["GoalAi.podspec"]
    )
  ],
  swiftLanguageModes: [.v5]
)
