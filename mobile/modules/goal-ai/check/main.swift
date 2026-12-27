// Runs the shipping planner on a Mac.
//   goal-ai                                      is the model there?
//   goal-ai path <goal> <hint> [stop after s]    one line for each finished part, then the result
import Foundation
import FoundationModels

setvbuf(stdout, nil, _IOLBF, 0)
let args = CommandLine.arguments
if args.count < 4 {
  var name = ""
  if #available(macOS 27.0, *) { name = SystemLanguageModel.default.variant.displayName }
  print(PathPlanner.status, name)
  exit(0)
}

let planner = PathPlanner()
await planner.warmUp()
try await Task.sleep(for: .seconds(1.5))  // The player is typing.
let start = Date()
func seconds() -> String { String(format: "%.2f", Date().timeIntervalSince(start)) }
if args.count > 4, let limit = Double(args[4]) {
  Task { try? await Task.sleep(for: .seconds(limit)); await planner.stop() }
}
do {
  let result = try await planner.write(run: "check", goal: args[2], hint: args[3]) { print("part", seconds(), $0) }
  print("done", seconds(), result)
} catch {
  print("error", seconds(), PathPlanner.reason(error), String(reflecting: error).prefix(300).replacingOccurrences(of: "\n", with: " "))
}
