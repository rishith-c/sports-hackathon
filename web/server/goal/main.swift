// The helper that ../path.ts starts. It loads the model, waits for one line {"goal":"...","hint":"..."}, and answers in
// lines of JSON: {"part":{...}} each time a piece is finished, then {"done":{...}} or {"error":"why"}.
// It also ends when its input closes, so nothing is left behind when the dev server stops.
import Foundation

struct Ask: Decodable { var goal: String; var hint: String }

setvbuf(stdout, nil, _IOLBF, 0)
let planner = PathPlanner()
await planner.warmUp()
guard let line = readLine(), let ask = try? JSONDecoder().decode(Ask.self, from: Data(line.utf8)) else { exit(0) }
guard PathPlanner.status == "ready" else {
  print("{\"error\":\"\(PathPlanner.status)\"}")
  exit(0)
}
do {
  let json = try await planner.write(run: "", goal: ask.goal, hint: ask.hint) { print("{\"part\":\($0)}") }
  print("{\"done\":\(json)}")
} catch {
  print("{\"error\":\"\(PathPlanner.reason(error))\"}")
}
