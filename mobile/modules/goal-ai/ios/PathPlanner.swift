import Foundation
import FoundationModels

// Turns the player's goal into a training path with Apple's on-device model. The model picks the movement, the skills that
// matter most for this goal, how hard, and the name. Guided generation means it can only pick skills the phone can measure.
// src/ai/path.ts makes the lessons from that. Their words, limits and facts are written by hand in src/ai/skills.ts.
// No Expo in this file, so check/main.swift can run exactly this code on a Mac.

// The names must be the same as in src/ai/skills.ts. check/path.test.ts compares them.
@Generable enum HighSkill: String { case dip, legs, arms, landing, squatDeep, squatSlow, squatFast }
@Generable enum FarSkill: String { case arms, legs, landing, dip, angle, squatDeep, squatSlow, squatFast }
@Generable enum SquatSkill: String { case squatDeep, squatSlow, squatSmooth, squatFast, squatSteady, squatHigh }
@Generable enum PushupSkill: String { case pushLine, pushDeep, pushSlow, pushSmooth, pushFast, pushHead, pushHigh }

@Generable struct HighPath { @Guide(description: "Most important for this goal first", .count(3...5)) var skills: [HighSkill] }
@Generable struct FarPath { @Guide(description: "Most important for this goal first", .count(3...5)) var skills: [FarSkill] }
@Generable struct SquatPath { @Guide(description: "Most important for this goal first", .count(3...5)) var skills: [SquatSkill] }
@Generable struct PushupPath { @Guide(description: "Most important for this goal first", .count(3...5)) var skills: [PushupSkill] }

@Generable enum Training {
  case jumpHigh(HighPath), jumpFar(FarPath), squat(SquatPath), pushup(PushupPath)

  /// The names in web/src/contract.ts.
  static let exercises = ["jumpHigh": "highjump", "jumpFar": "broadjump", "squat": "squat", "pushup": "pushup"]
}

@Generable enum Player: String { case beginner, regular, athlete }

/// The model writes these in this order, so it settles who the path is for before it picks the skills.
@Generable struct ModelPath {
  @Guide(description: "beginner for first tries, athlete for competitions, otherwise regular") var player: Player
  var training: Training
  @Guide(description: "Reps in the last lesson, the real test of the goal", .range(2...12)) var testReps: Int
  @Guide(description: "A friendly name for this path, two to four words, about what the player will be able to do") var title: String
}

/// What goes to the app, whole or still being written. A field is there only once the model has finished it.
struct PathDraft: Codable, Equatable, Sendable {
  var player: String?
  var exercise: String?
  var skills: [String] = []
  var testReps: Int?
  var title: String?

  var json: String { String(decoding: (try? JSONEncoder().encode(self)) ?? Data("{}".utf8), as: UTF8.self) }
}

// What a coach's advice can be about. other: nothing the phone can measure.
@Generable enum JumpFix: String { case dip, quickDip, arms, legs, landing, angle, jumpUp, other }
@Generable enum SquatFix: String { case squatDeep, squatHigh, squatSlow, squatSmooth, squatFast, squatSteady, other }
@Generable enum PushupFix: String { case pushLine, pushDeep, pushHigh, pushSlow, pushSmooth, pushFast, pushHead, other }

actor PathPlanner {
  static let instructions = """
    You plan short training paths for a phone that films the player. It measures only four movements. \
    Pick the one that helps the goal most:
    jumpHigh: a standing jump straight up. For height, dunking, basketball, volleyball, headers, explosive legs, landings.
    jumpFar: a standing jump forward. For distance, broad jump, long jump, sprint starts.
    squat: for strong legs, running, skiing, cycling, hiking, moving well.
    pushup: for chest, arms, shoulders, core, swimming, boxing, throwing.

    Then pick only the 3 to 5 skills that matter most for this goal, the most important one first. \
    Different goals need different skills:
    higher: dip, legs, arms. dunking: legs, arms, squatFast, dip. explosive: squatFast, legs, dip. \
    landings: landing, squatSlow, dip.
    further: arms, legs, angle. long jump: legs, angle, arms, landing. sprint starts: squatFast, legs, angle.
    strong legs: squatDeep, squatSlow, squatSmooth. running: squatSteady, squatFast, squatSlow. moving well: squatDeep, squatSteady, squatSmooth.
    first push-ups: pushLine, pushSlow, pushDeep. strength: pushDeep, pushSlow, pushSmooth. \
    better push-ups: pushLine, pushDeep, pushSlow, pushHead. speed or power: pushFast, pushDeep, pushLine.
    Pain, illness or old age: beginner, and only squatHigh, squatSlow, squatSmooth or pushHigh, pushSlow, pushSmooth. No jumps.

    dip: bend before the jump. legs: finish the push. angle: forward, not up. Deep: go lower. Slow: slow going down. \
    Smooth: slow coming up. Fast: explode up. Steady: no wobble. Line: straight body. Head: still head. High: only a small bend.

    If the goal says how many reps, use that number for testReps.
    Write the title in plain, friendly English, in sentence case. Do not repeat the goal. \
    Never say that anything is safe, heals, protects or prevents.
    """
  /// Always the most likely answer, so the same goal gives the same path.
  private static let options = GenerationOptions(samplingMode: .greedy)
  private static let promptStart = "The player's goal: "

  private var ready: LanguageModelSession?
  private var running: (run: String, task: Task<String, any Error>)?

  /// "ready", or why not: "off", "unsupported" or "downloading".
  static var status: String {
    switch SystemLanguageModel.default.availability {
    case .available: "ready"
    case .unavailable(.appleIntelligenceNotEnabled): "off"
    case .unavailable(.modelNotReady): "downloading"
    case .unavailable: "unsupported"
    }
  }

  /// Loads the model early, while the player is still typing.
  func warmUp() {
    guard ready == nil, Self.status == "ready" else { return }
    let session = LanguageModelSession(instructions: Self.instructions)
    session.prewarm(promptPrefix: Prompt(Self.promptStart))
    ready = session
  }

  /// Writes one path. `onPart` gets the draft each time another part is finished. A new call stops the one before.
  func write(run: String, goal: String, hint: String, onPart: @escaping @Sendable (String) -> Void) async throws -> String {
    running?.task.cancel()
    // Every goal gets a new session, so one player's words never reach the next path.
    let session = ready ?? LanguageModelSession(instructions: Self.instructions)
    ready = nil
    let task = Task {
      var last = PathDraft()
      let stream = session.streamResponse(to: "\(Self.promptStart)\"\(goal)\"\n\(hint)", generating: ModelPath.self, options: Self.options)
      for try await snapshot in stream {
        try Task.checkCancellation()
        let draft = Self.finished(snapshot.rawContent)
        if draft != last {
          last = draft
          onPart(draft.json)
        }
      }
      try Task.checkCancellation()
      return last.json
    }
    running = (run, task)
    return try await task.value
  }

  /// Stops this run, or whatever is running when none is named. A late stop never hits a newer run.
  func stop(run: String? = nil) {
    guard run == nil || run == running?.run else { return }
    running?.task.cancel()
    running = nil
  }

  /// Which skill a coach's advice is about, or "other".
  func skill(for exercise: String, advice: String) async throws -> String {
    let session = LanguageModelSession(instructions: """
      Say which skill the coach's advice is about.
      dip: bend deeper before the jump. quickDip: bend less or go sooner. arms: the arm swing. legs: straighten the legs at take-off. \
      landing: land softer. angle: jump more forward. jumpUp: jump more upward.
      Deep: go lower. High: do not go so low. Slow: slower going down. Smooth: slower coming up. Fast: faster coming up. \
      Steady: less wobble. Line: level hips. Head: still head.
      other: anything else.
      """)
    let prompt = "The advice: \"\(advice)\""
    switch exercise {
    case "squat": return try await session.respond(to: prompt, generating: SquatFix.self, options: Self.options).content.rawValue
    case "pushup": return try await session.respond(to: prompt, generating: PushupFix.self, options: Self.options).content.rawValue
    default: return try await session.respond(to: prompt, generating: JumpFix.self, options: Self.options).content.rawValue
    }
  }

  /// The parts of a half-written answer that will not change any more: a part is finished once the next one has begun.
  private static func finished(_ content: GeneratedContent) -> PathDraft {
    var d = PathDraft()
    guard let p = try? JSONSerialization.jsonObject(with: Data(content.jsonString.utf8)) as? [String: Any] else { return d }
    let training = p["training"] as? [String: Any]
    if training != nil { d.player = p["player"] as? String }
    if let value = training?["value"] as? [String: Any] {
      d.exercise = (training?["type"] as? String).flatMap { Training.exercises[$0] }
      let skills = value["skills"] as? [String] ?? []
      d.skills = p["testReps"] != nil ? skills : Array(skills.dropLast())
    }
    if p["title"] != nil { d.testReps = p["testReps"] as? Int }
    if content.isComplete { d.title = p["title"] as? String }
    return d
  }

  /// "declined" when Apple's safety check or the model said no to the words, otherwise "failed".
  static func reason(_ error: any Error) -> String {
    if #available(iOS 27.0, macOS 27.0, *), let e = error as? LanguageModelError {
      switch e {
      case .guardrailViolation, .refusal, .unsupportedLanguageOrLocale: return "declined"
      default: return "failed"
      }
    }
    // What iOS 26 throws. Deprecated since 27, but still needed there.
    if let e = error as? LanguageModelSession.GenerationError {
      switch e {
      case .guardrailViolation, .refusal, .unsupportedLanguageOrLocale: return "declined"
      default: return "failed"
      }
    }
    return "failed"
  }
}
