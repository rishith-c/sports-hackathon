import ExpoModulesCore

/// Thin wrapper. The real work is in PathPlanner.swift.
public final class GoalAiModule: Module {
  private let planner = PathPlanner()

  public func definition() -> ModuleDefinition {
    Name("GoalAi")
    Events("part")

    Function("status") { PathPlanner.status }
    Function("warmUp") { () -> Void in
      let planner = self.planner
      Task { await planner.warmUp() }
    }
    Function("stop") { () -> Void in
      let planner = self.planner
      Task { await planner.stop() }
    }

    AsyncFunction("write") { (run: String, goal: String, hint: String) async -> [String: String] in
      do {
        let json = try await self.planner.write(goal: goal, hint: hint) { [weak self] json in
          self?.sendEvent("part", ["run": run, "json": json])
        }
        return ["json": json]
      } catch {
        return ["error": PathPlanner.reason(error)]
      }
    }

    AsyncFunction("skill") { (exercise: String, advice: String) async -> String in
      (try? await self.planner.skill(for: exercise, advice: advice)) ?? ""
    }

    OnDestroy {
      let planner = self.planner
      Task { await planner.stop() }
    }
  }
}
