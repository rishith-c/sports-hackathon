// The helper that ../talk.ts starts. It fills in a small form with Apple's on-device model.
// One line {"instructions","question","ids"} in, one line {"done":"..."} or {"error":"why"} out. It ends when its input closes,
// so nothing is left behind when the dev server stops.
import Foundation
import FoundationModels

struct Ask: Decodable { var instructions: String; var question: String; var ids: [String] }

func form(_ ids: [String]) throws -> GenerationSchema {
  typealias Field = DynamicGenerationSchema.Property
  func choice(_ name: String, _ options: [String], optional: Bool = false) -> Field { Field(name: name, schema: DynamicGenerationSchema(name: name, anyOf: options), isOptional: optional) }
  let root = DynamicGenerationSchema(name: "Answer", properties: [
    choice("act", ["none", "ready", "jump", "path"]), choice("ready", ids, optional: true),
    Field(name: "goal", description: "For path: the goal in the player's own words, short", schema: DynamicGenerationSchema(type: String.self), isOptional: true),
  ])
  return try GenerationSchema(root: root, dependencies: [])
}

func out(_ key: String, _ value: String) {
  print(String(decoding: try! JSONEncoder().encode([key: value]), as: UTF8.self))
}

setvbuf(stdout, nil, _IOLBF, 0)
while let line = readLine() {
  guard let ask = try? JSONDecoder().decode(Ask.self, from: Data(line.utf8)) else { out("error", "bad"); continue }
  guard case .available = SystemLanguageModel.default.availability else { out("error", "missing"); continue }
  do {
    let session = LanguageModelSession(instructions: ask.instructions)
    out("done", try await session.respond(to: ask.question, schema: try form(ask.ids), options: GenerationOptions(samplingMode: .greedy)).rawContent.jsonString)
  } catch { out("error", String(describing: error).prefix(160).description) }
}
