/**
 * What a goal is about, and the row of lessons for it. The first topic whose words fit is taken, so the exact ones stand first.
 * A step is "movement", or "movement.check" for one thing, then "|title|what it teaches" where the movement's own words do not fit.
 */
export interface Topic { words: RegExp; title: string; why: string; steps: string[] }

const BODY = 'The camera checks your body, not the ball.';
const t = (words: RegExp, title: string, why: string, ...steps: string[]): Topic => ({ words, title, why, steps });

/** For pain, an injury or an older player: slow, no jumps, nothing heavy. */
export const GENTLE: Topic = t(/$/, 'Gentle start', 'Slow and easy, no jumps. Ask a doctor or physio before you start, and stop if it hurts.',
  'armsup.held|Reach up tall|Stand tall and stretch your arms up', 'lateralraise.range|Lift your arms|Up to shoulder height, slowly', 'glutebridge.range|Lift your hips|Lie down and lift your hips slowly', 'stork.held|Stand on one leg|Hold on to a chair if you need to', 'glutebridge|Hips up, slowly');

export const TOPICS: Topic[] = [
  // Football
  t(/\bq\.? ?b\b|quarter ?-?back|\bspirals?\b|\b(throw|pass)\w*\b.*\bfoot ?ball|\bfoot ?ball\b.*\b(throw|pass)/i, 'Quarterback', `Stand, load, step and let it fly. ${BODY}`,
    'ready|Ready in the pocket|Feet wide, knees bent, both hands up', 'throw.elbowHigh|Elbow up|Bring your elbow as high as your shoulder', 'throw.cockElbow|Make an L|Bend your arm before the throw', 'sidelunge|Slide in the pocket|Move sideways and stay low', 'throw.stride|Step at your receiver|A big step with your front foot', 'throw.reach|Let it fly|A long arm as you let go', 'throw.elbowHigh+cockElbow|Load like a QB|Elbow up and bent, both at once', 'throw|The whole throw|Load, step and let it fly'),
  t(/\breceivers?\b|\bcatch|\bwide ?outs?\b|\bwr\b|\btight end|\broute running|\bgood hands\b/i, 'Catching', `Meet the ball with long arms, then bring it in. ${BODY}`,
    'ready|Ready to catch|Knees bent, both hands up', 'catch.meet|Reach for the ball|Meet it with long arms', 'catch.range|Bring it in|Pull the ball to your chest', 'highcatch|High catch|Both hands up over your head', 'scoop|Low catch|Bend your knees, not your back', 'kneedrive|Run your route|Drive your knee up', 'catch|The whole catch|Reach, catch and tuck it in'),
  t(/\bpunt|field goal|kick ?-?offs?\b|\bkicker\b/i, 'Kicking a football', `Swing from the hip with a long leg. ${BODY}`,
    'stork|Stand on one leg|Your standing leg holds you still', 'legraise|Strong hips|Lift long legs, slowly', 'strike.range|Swing from the hip|A big swing, all the way through', 'strike.leg|Long leg|Straighten your knee through the ball', 'frontkick|High finish|Kick up high, like a punt', 'strike|The whole kick|Swing, hit and follow through'),
  t(/\bline ?men?\b|\blinebackers?\b|\bpass rush|\bblocking\b(?!.*volley)|\bfoot ?ball\b|\bnfl\b|\brunning back/i, 'Football', `Low stance, strong push, fast feet. ${BODY}`,
    'ready|Low stance|Knees bent, back long, eyes up', 'squat.range|Legs that push|Sit deep, then drive up', 'chestpass|Two-hand push|Push out with both arms', 'sidelunge|Move sideways|Stay low as you slide', 'kneedrive|Fast feet|Drive your knee up', 'throw|Throw it|Elbow up, step, let go', 'catch|Catch it|Reach out and tuck it in'),
  // Soccer and goalkeeping
  t(/goal ?-?(keep|tend|ie)|\bkeeper\b/i, 'Goalkeeper', `Ready, low, high and sideways. ${BODY}`,
    'ready|Set position|Knees bent, hands out in front', 'sidelunge|Push sideways|One big step, stay low', 'scoop|Low save|Get down with both hands', 'highcatch|High catch|Reach up with both hands', 'lunge|Strong legs|One big step, straight down', 'chestpass|Throw it out|Push it away fast', 'highcatch.range+long|Take the cross|As high as you can reach'),
  t(/soccer|kick ?-?ball|\bfu?tbol\b|fútbol|penalt|\bfree ?kicks?\b|\bstriker\b|kick (a|the|my) ball|\bjuggl/i, 'Soccer', `Balance, swing and follow through. ${BODY}`,
    'stork|Stand on one leg|Your standing leg holds you still', 'strike.range|Swing from the hip|Kick all the way through', 'strike.leg|Long leg|Straighten your knee through the ball', 'sidelunge|Change direction|Push off to the side', 'kneedrive|Run faster|Drive your knee up', 'plank.held|Strong middle|Hold your body in one line', 'strike|The whole kick|Swing, hit and follow through'),
  // Volleyball before tennis: both serve
  t(/volley ?-?ball|\bspik(e|ing)\b|\bbump|\bdigs?\b|\blibero\b/i, 'Volleyball', `Bump, set and hit. ${BODY}`,
    'ready|Ready position|Low, with your hands out', 'forearmpass.table|Make a table|Straight arms, side by side', 'forearmpass|Bump|Lift with your legs', 'overheadpush|Set|Push up from your forehead', 'highcatch|Block|Both hands up high', 'highjump.arms|Jump with your arms|Swing them up as you jump', 'hitup|Spike and serve|Hit it at the top of your reach'),
  // Basketball
  t(/lay ?-?ups?\b|euro ?-?step|finish(ing)? at the (rim|basket)/i, 'Layup', `Drive your knee, reach high. ${BODY}`,
    'pound.handTop|Keep it low|Push the ball down below your hips', 'kneedrive|Drive your knee|Knee up as high as your hip', 'stork|Take off from one leg|Stand strong on one leg', 'highjump.legs|Push off|Push until your legs are long', 'highcatch|Reach high|Long arms at the top', 'crossover|Get past them|Low and quick', 'kneedrive.range+tall|Up to the rim|Knee up and stay tall'),
  t(/rebound|\bbox(ing)? out\b/i, 'Rebounds', `Low first, then high with both hands. ${BODY}`,
    'ready|Box out|Low and wide', 'squat.range|Load your legs|Sit back, chest up', 'highjump.arms|Swing up|Throw your arms up', 'highcatch|Grab it high|Both hands over your head', 'highjump.landing|Land soft|Bend your knees as you land', 'chestpass|First pass out|Push it away fast', 'highcatch|Again and again|Every one just as high'),
  t(/\b(defen[cs]e|defend(ing|er)?|guard(ing)?|steals?)\b(?!.*(self|martial))/i, 'Defence', 'Low, wide and quick to both sides.',
    'ready|Defensive stance|Low, with your hands out', 'sidelunge|Slide your feet|One long step to the side', 'wallsit|Legs that last|Hold it low', 'highcatch|Hands up|Reach up without a jump', 'kneedrive|Sprint back|Drive your knee up', 'plank.held|Strong middle|Hold your body in one line', 'ready|Stance, longer|Stay down the whole time'),
  t(/\bhandl(e|es|ing)\b|dribbl|ball ?-?control/i, 'Handles', `Five dribbles, low and with your eyes up. ${BODY}`,
    'pound.handTop|Pound it low|Hand below your hips', 'pound.kneeBend+lean|Sit into it|Knees bent, chest up', 'pound.rhythm+variation|Fast and even|Like a drum', 'crossover|Crossover|One low push to the other hand', 'inandout|In and out|A fake with the same hand', 'betweenlegs|Between the legs|A big step, then push it through', 'behindback|Behind the back|Wrap it round you', 'crossover.handTop+kneeBend+rhythm|Your best handles|Low, bent and fast'),
  t(/\bchest pass|\bpass(ing|es)?\b/i, 'Passing', `Step, push and long arms. ${BODY}`,
    'ready|Triple threat|Knees bent, hands ready', 'chestpass.range|Push it out|Finish with long arms', 'chestpass.level|Straight at the chest|Hands level with your shoulders', 'overheadpush|Over the top|Push up and out', 'throw|One-hand pass|Elbow up, step, let go', 'catch|Catch it back|Meet it with long arms', 'chestpass|The whole pass|Fast and straight'),
  // Throws that are not a jump shot
  t(/\bshot ?-?put|javelin|discus|hammer throw|axe throw|dodge ?-?ball|\bhand ?-?ball|water ?-?polo/i, 'Throwing far', `Legs first, then a long arm. ${BODY}`,
    'squat.range|Load your legs|Sit back, chest up', 'throw.cockElbow|Bend your arm|Make an L before the throw', 'throw.elbowHigh|Elbow up|As high as your shoulder', 'lungehold|Long and strong|Hold a big step', 'throw.stride|Big step|Step at your target', 'throw.reach|Long arm|Reach out as you let go', 'throw|The whole throw|Legs, step, arm'),
  // Hockey, golf and bats
  t(/hockey|slap ?-?shot|lacrosse|\blax\b/i, 'Stick and ball', `Low stance and a big turn. ${BODY}`,
    'ready|Low stance|Knees bent, eyes up', 'sidelunge|Push off|One long step to the side', 'golfturn.lead|Long front arm|Keep it straight as you turn', 'golfturn|Wind up|Turn your shoulders, then swing', 'wallsit|Legs that last|Hold it low', 'plank.held|Strong middle|Hold your body in one line', 'golfturn|The whole shot|Turn back and swing through'),
  t(/golf|\bputt(ing|s|er)?\b|\btee shot|\bchip shot/i, 'Golf swing', `Turn, long front arm, still head. ${BODY}`,
    'hinge|Set up|Push your hips back, back long', 'golfturn.lead|Long front arm|Keep it straight as you turn', 'golfturn.range|Turn back|Bring your hands up high', 'stork|Balance|Stand still on one leg', 'sideplank.held|Strong sides|Hold your body in one line', 'golfturn|The whole swing|Turn back and swing through'),
  t(/\bbat(s|ting|ter)?\b|home ?-?runs?|cricket|\bhit(ting)?\b.*\b(base|soft)? ?ball/i, 'Batting', `Load, turn and long arms. ${BODY}`,
    'ready|In the box|Knees bent, hands up', 'batswing.knees|Stay low|Keep your knees bent', 'golfturn|Load and turn|Turn your shoulders back', 'batswing.range|Long arms|Reach out through the ball', 'sideplank.held|Strong sides|Hold your body in one line', 'lunge|Strong legs|One big step, straight down', 'batswing|The whole swing|Load, turn, long arms'),
  t(/field(ing|er)\b|ground ?-?balls?|grounders?|short ?-?stop|(in|out) ?-?field/i, 'Fielding', `Get low, then throw. ${BODY}`,
    'ready|Ready position|Low, with your hands out', 'scoop.range|Get down|Bend your knees, not your back', 'scoop.hands|Hands to the ground|Fingers down low', 'sidelunge|Move to the ball|One long step to the side', 'highcatch|Fly ball|Both hands up high', 'throw.stride|Step and throw|Step at first base', 'scoop|The whole play|Down, scoop and up'),
  t(/soft ?-?ball.*pitch|pitch.*soft ?-?ball|windmill|bowling|\bbowl(s|er)?\b|corn ?-?hole|\bcurling\b|horse ?-?shoes?|bocce|under ?-?hand/i, 'Underhand', `A long, smooth arm. ${BODY}`,
    'lungehold|Hold the slide|One long step, stay tall', 'underhand.long|Long arm|Keep it straight', 'underhand.range|Swing through|Finish out in front', 'underhand.knees|Get low|Bend your knees as you let go', 'stork|Balance|Stand still on one leg', 'underhand|The whole swing|Step, swing and let go'),
  t(/pitch|curve ?-?ball|fast ?-?ball|base ?-?ball|soft ?-?ball/i, 'Pitching and throwing', `Leg up, big step, long arm. ${BODY}`,
    'stork|Leg up|Stand still on one leg', 'throw.elbowHigh|Elbow up|As high as your shoulder', 'throw.cockElbow|Make an L|Bend your arm before the throw', 'throw.stride|Big step|Step at your target', 'throw.reach|Long arm|Reach out as you let go', 'scoop|Field it|Get down with both hands', 'batswing|Hit it|Load, turn, long arms', 'throw|The whole throw|Leg, step, arm'),
  // Rackets
  t(/tennis|badminton|\bsquash\b|racket|racquet|\bpadel\b|ping ?-?pong|\bserv(e|es|ing)\b|\bfore ?-?hand|\bback ?-?hand|\bpaddle\b/i, 'Racket swing', `Ready, turn, swing and serve. ${BODY}`,
    'ready|Split step|Knees bent, racket up', 'forehand.knees|Stay low|Keep your knees bent', 'forehand.range|Swing through|Finish in front of you', 'batswing|Two-handed backhand|Both arms long', 'sidelunge|Move to the ball|One long step to the side', 'hitup.range|Serve: long arm|Hit it at the top', 'hitup|Serve|Reach up high', 'forehand|The whole forehand|Turn, swing, finish'),
  t(/frisbee|\bdisc\b|\bultimate\b/i, 'Frisbee', `Step, turn and a flat arm. ${BODY}`,
    'ready|Ready stance|Knees bent', 'forehand|Turn and swing|From the side, all the way through', 'lunge|Step into it|One big step', 'catch|Two-hand catch|Reach out and bring it in', 'highcatch|High catch|Both hands up', 'forehand|The whole throw|Turn, swing, finish'),
  // Fighting
  t(/kick ?-?box|karate|taekwondo|\btkd\b|martial|kung ?-?fu|\bmma\b|\bufc\b|muay|self ?-?defen[cs]e|\b(front|high|round ?-?house) ?-?kicks?\b|\bkick(s|ing)?\b/i, 'Kicks and punches', 'Guard up, long arm, long leg. Practise in the air, not on people.',
    'ready|Fighting stance|Knees bent, hands up', 'punchout.range|Long punch|All the way out', 'punchout.level|Shoulder height|Straight ahead', 'kneedrive|Knee up|As high as your hip', 'frontkick.leg|Long leg|Straighten your knee', 'stork|Balance|Stand still on one leg', 'frontkick|The whole kick|Knee up, then snap'),
  t(/\bbox(ing|er)?\b|\bpunch|\bjabs?\b|\bhooks?\b|upper ?-?cut/i, 'Boxing', 'Guard up, long arm, quick back. Practise in the air, not on people.',
    'ready|Boxing stance|Knees bent, hands up', 'punchout.range|Long punch|All the way out', 'punchout.level|Shoulder height|Straight ahead', 'sidelunge|Slip to the side|Bend your legs, not your back', 'climber|Fast feet|Knees in, quick', 'plank.held|Strong middle|Hold your body in one line', 'punchout|One, two|Out and straight back'),
  t(/wrestl|\bjudo\b|jiu|\bbjj\b|grappl|rugby|\bsumo\b|tackl/i, 'Grappling', 'Low stance, strong pull, strong push.',
    'ready|Low stance|Knees bent, hands out', 'squat.range|Strong legs|Sit deep, chest up', 'row|Pull them in|Elbows back', 'chestpass|Push them off|Both arms long', 'lunge|Shoot in|One big step, straight down', 'glutebridge|Bridge|Lift your hips off the floor', 'plank|Hold on|One straight line'),
  t(/\bfenc(e|ing)\b|sword|sabre/i, 'Fencing', 'Long step, long arm, straight back.',
    'ready|On guard|Knees bent, stay low', 'punchout|Long arm|All the way out', 'lunge|Lunge|One big step, straight down', 'lungehold|Hold the lunge|Stay tall', 'sidelunge|Move your legs|Push off to the side', 'lunge|The whole lunge|Out and back'),
  // Bars, floor and weights
  t(/pull ?-?ups?\b|chin ?-?ups?\b|muscle ?-?ups?\b|\bpullups?\b/i, 'Pull-ups', 'From hanging to your first clean pull-up. You need a bar that holds you.',
    'deadhang.held|Just hang|Long arms, hold on', 'row|Pull with your back|Elbows back', 'bicepscurl|Strong arms|Up, then slowly down', 'hangingraise|Hang and lift|Lift your legs without a swing', 'pullup.tempo|Slow way down|Count to two on the way down', 'pullup.range|Chin over the bar|All the way up', 'pullup|The whole pull-up|All the way up, slowly down'),
  t(/climb|boulder|\bninja\b|\brope\b(?!.*(jump|skip))|\bgrip\b|monkey ?-?bars?/i, 'Climbing', 'Hang, pull and push with your legs. You need a bar that holds you.',
    'deadhang.held|Just hang|Long arms, hold on', 'row|Pull with your back|Elbows back', 'lunge|Push with your legs|One big step', 'hangingraise|Feet up|Lift your legs without a swing', 'plank.held|Strong middle|Hold your body in one line', 'stork|Balance|Stand still on one leg', 'pullup|Pull yourself up|All the way up, slowly down'),
  t(/push ?-?ups?\b|press ?-?ups?\b|\bbench\b|\bchest\b|\bpecs?\b/i, 'Push-ups', 'A straight body, all the way down.',
    'plank.held|Hold the top|Body in one line', 'pushup.line|Straight as a plank|Hips level', 'pushup.tempo|Slow way down|Count to two', 'pushup.range|All the way down|Elbows to a right angle', 'dip|Strong triceps|Bend your elbows back', 'climber|Hold and move|Knees in, hips low', 'pushup|The whole push-up|Down slowly, straight back up'),
  t(/hand ?-?stand|head ?-?stand|cart ?-?wheel|gymnast|tumbl|\bback ?-?(flip|hand ?-?spring)|somersault/i, 'Handstand and tumbling', 'Strong arms, tight middle, long body. Learn to go upside down with a coach next to you.',
    'plank|Tight body|One straight line', 'armsup|Long line|Arms by your ears', 'boat|Hollow middle|Lift your feet and hold', 'shoulderpress|Push up|Arms all the way up', 'toetouch|Fold|Long legs, hands down', 'pushup|Strong arms|Down slowly, straight back up', 'armsup|The whole line|Tall from hands to heels'),
  t(/\babs?\b|\bcore\b|six ?-?pack|sit ?-?ups?\b|crunch|planks?\b|stomach|\bbelly\b|curl ?-?ups?\b/i, 'Strong middle', 'Hold, curl and lift. Slow is harder.',
    'plank.held|Hold a plank|Body in one line', 'curlup|Curl up|Shoulders off the floor', 'sideplank.held|Side plank|Hips up', 'legraise|Leg raise|Long legs, slowly down', 'climber|Mountain climber|Knees in, quick', 'boat|Boat|Lift your feet and hold', 'situp|Sit-up|All the way up, slowly down'),
  t(/\bdead ?-?lifts?\b|posture|slouch|\brows?\b|\bhinge|\blats?\b|\b(my|strong(er)?|bigger|wide(r)?) back\b/i, 'Back and posture', 'Stand tall, hinge and pull.',
    'armsup|Stand tall|Arms by your ears', 'hinge.range|Hinge|Push your hips back, back long', 'row.behind|Elbows back|Pull behind you', 'glutebridge|Lift your hips|Squeeze at the top', 'row|Row|Pull, then slowly down', 'plank.held|Strong middle|Hold your body in one line', 'hinge|The whole hinge|Hips back, stand tall'),
  t(/bicep|tricep|\barms?\b|\bcurls?\b|shoulders?\b|\bdips?\b|\bdelts?\b/i, 'Arms and shoulders', 'Curl, press, lift and dip. Water bottles work too.',
    'bicepscurl.range|Curl|All the way up', 'bicepscurl.tempo|Slow way down|Count to two', 'shoulderpress|Press|Arms all the way up', 'lateralraise|Lift to the side|Up to your shoulders', 'dip|Dip|Bend your elbows back', 'pushup|Push-up|Down slowly, straight back up', 'shoulderpress|Strong press|Every one the same'),
  // Water
  t(/swim|free ?-?style|(back|breast)stroke|butterfly|\bdiv(e|ing)\b/i, 'Swimming, on land', 'Big arms, a long body and strong hips, before you get in the water.',
    'armsup|Long body|Arms by your ears', 'armwheel|Big arms|Reach far in front, over the top', 'legraise|Kick from the hip|Long legs', 'row|Pull the water|Elbows back', 'plank.held|Flat in the water|Hold your body in one line', 'glutebridge|Hips up|Squeeze at the top', 'armwheel|Keep swimming|Every stroke just as big'),
  t(/\browing\b|\browers?\b|kayak|canoe|paddl/i, 'Rowing and paddling', 'Legs, then back, then arms.',
    'hinge|Swing your back|Hips back, back long', 'row|Pull|Elbows back', 'squat|Push with your legs|Down, then drive up', 'boat|Strong middle|Lift your feet and hold', 'golfturn|Turn|Turn your shoulders', 'row|The whole stroke|Pull, then slowly out'),
  // Balance, bend and dance
  t(/yoga|pilates|balance|warrior|tai ?-?chi/i, 'Balance and yoga', 'Hold still, breathe and stay tall.',
    'armsup|Mountain|Arms up, stand tall', 'stork|One leg|Knee up and hold', 'lungehold|Long lunge|Stay tall over your hips', 'toetouch|Forward fold|Long legs, hands down', 'boat|Boat|Lift your feet and hold', 'plank|Plank|One straight line', 'stork|One leg, longer|Quiet and tall'),
  t(/flexib|stretch|\bsplits?\b|\btoes\b|mobil|warm ?-?ups?\b|loosen|limber/i, 'Loose and long', 'Slow bends, never into pain.',
    'armsup|Reach up|Arms by your ears', 'toetouch.range|Fold down|Hands to your toes', 'toetouch.legs|Long legs|Soft but straight knees', 'sidelunge|Side to side|Sit into one leg', 'lungehold|Open your hips|Long step, stay tall', 'plie|Open your knees|Sit straight down', 'toetouch|The whole fold|Slowly down, slowly up'),
  t(/danc|ballet|cheer|hip ?-?hop|pirouette|salsa|figure ?-?skat|ballerina/i, 'Dance', 'Turn out, balance and lift.',
    'plie.range|Plié|Heels down, knees out', 'armsup|Tall and long|Arms up, shoulders down', 'stork|Balance|One leg, stay tall', 'frontkick|Kick|Long leg, stay tall', 'sidelunge|Side step|Sit into one leg', 'jumpingjack|On the beat|Arms all the way up', 'plie|Slow plié|Down and up, no rush'),
  t(/archer|\bbows?\b|\barrows?\b/i, 'Archery', 'Stand still, draw, elbow high. No real arrows at home.',
    'armsup|Stand tall|Long and still', 'drawbow.range|Full draw|Hand to your chin', 'drawbow.elbowUp|Elbow up|Level with your shoulder', 'row|Strong back|Elbows back', 'stork|Stay still|Stand on one leg', 'drawbow|The whole draw|Smooth back, then hold'),
  t(/skat(e|es|ing|er)|\bski(s|ing|er)?\b|snow ?-?board|\bsurf|long ?-?board|wake ?-?board/i, 'Boards and blades', 'Low, loose and balanced.',
    'ready|Ride low|Knees bent, arms out', 'wallsit|Legs that last|Hold it low', 'sidelunge|Push off|One long step to the side', 'stork|One leg|Knee up and hold', 'highjump.landing|Land soft|Bend your knees as you land', 'squat|Deep and up|Sit back, chest up', 'ready|Low, for longer|Stay down the whole time'),
  t(/cycl|\bbik(e|es|ing|er)\b|spin class|horse ?-?back|equestrian|\briding\b/i, 'Riding', 'Strong legs, still hips.',
    'squat|Strong legs|Sit back, chest up', 'wallsit|Legs that last|Hold it low', 'kneedrive|Knee up|As high as your hip', 'glutebridge|Push from the hips|Squeeze at the top', 'plank.held|Still hips|Hold your body in one line', 'lunge|One leg at a time|One big step, straight down'),
  // Legs, running and jumps
  t(/\bjump ?-?rop|\bskip|double ?-?unders?/i, 'Jump rope', 'Small, soft and on the beat.',
    'jumpingjack|Find the beat|Arms all the way up', 'highjump.landing|Land soft|Bend your knees as you land', 'heelback|Quick heels|Heel to your seat', 'running|Fast feet|Knees up', 'plank.held|Strong middle|Hold your body in one line', 'jumpingjack|Keep the beat|Every one the same'),
  t(/\b(broad|long|standing long)[ -]?jump|\bjump(?:ing)? (?:far|further|farther)|\bjump distance/i, 'Broad jump', 'Swing forward, push off with both feet and hold the landing.',
    'broadjump.dip|Load your legs|Bend your knees before takeoff', 'broadjump.arms|Use your arms|Reach back, then swing forward', 'broadjump.legs|Finish the push|Extend both legs as you leave the ground', 'broadjump.landing|Stick the landing|Bend your knees and hold still', 'broadjump|The whole jump|Jump across the picture with both feet in view'),
  t(/jump|\bdunk|\bvertical\b|\bhops?\b|\bleap|plyo|explosi|\brim\b/i, 'Jump higher', 'Dip, swing, push and land soft.',
    'squat.range|Load your legs|Sit back, chest up', 'highjump.dip|Quick dip|Bend, then go', 'highjump.arms|Swing your arms|From far back', 'highjump.legs|Push the floor away|Until your legs are long', 'highjump.landing|Land soft|Bend your knees as you land', 'highjump|The whole jump|Dip, swing, push, land'),
  t(/\brun|sprint|\b\d+ ?k\b|marathon|\bjog|\bfast(er)?\b|\bspeed|hurdle|40 ?-?yard|\btrack\b/i, 'Running form', 'Knees up, heels up, stay tall.',
    'kneedrive.range|Knee up|As high as your hip', 'kneedrive.tall|Stay tall|Do not lean back', 'heelback|Heel up|To your seat', 'glutebridge|Push from the hips|Squeeze at the top', 'stork|One leg|Stand strong and still', 'lunge|Strong stride|One big step, straight down', 'running|Fast feet|Knees up, on the spot'),
  t(/squat|\blegs?\b|\bquads?\b|glute|\bbutt\b|lunge|thigh|\bcalf|\bcalves\b/i, 'Strong legs', 'Sit deep, one leg at a time, and hold.',
    'squat.range|Sit deep|Hips to your knees', 'squat.tempo|Slow way down|Count to two', 'wallsit|Hold it|Back flat on the wall', 'lunge|One leg|One big step, straight down', 'glutebridge|Hips up|Squeeze at the top', 'sidelunge|To the side|Sit into one leg', 'squat|The whole squat|Slowly down, strong up'),
  t(/agil|quick|foot ?-?work|reflex|\breact|coordinat/i, 'Quick feet', 'Low, fast and under control.',
    'ready|Ready stance|Knees bent, hands out', 'sidelunge|Side to side|Push off hard', 'heelback|Quick heels|Heel to your seat', 'climber|Fast knees|Hips low', 'stork|Stop and hold|One leg, stay still', 'highjump.landing|Land soft|Bend your knees as you land', 'running|Fast feet|Knees up, on the spot'),
  // Anything in basketball or with a hoop that is left
  t(/\bshoo?t|\bshots?\b|free ?-?throws?|three ?-?point|\bthrees\b|\b3s\b|\bjumper\b|basket ?-?ball|\bhoops?\b|\bnba\b|\bwnba\b/i, 'Jump shot', `Dip, elbow, reach and hold. ${BODY}`,
    'shot.kneeBend|Dip and go|Bend your knees first', 'shot.setElbow|Elbow under the ball|Bend your arm like an L', 'shot.releaseElbow|Long arm|Straighten your elbow as you let go', 'shot.armUp|Let go high|Reach up above your head', 'shot.follow|Hold your finish|Hand up until it lands', 'chestpass|Pass it|Push it out with both arms', 'shot|The whole shot|Dip, elbow, reach, hold'),
  t(/throw/i, 'Throwing', `Elbow up, step, long arm. ${BODY}`,
    'throw.elbowHigh|Elbow up|As high as your shoulder', 'throw.cockElbow|Make an L|Bend your arm before the throw', 'throw.stride|Big step|Step at your target', 'throw.reach|Long arm|Reach out as you let go', 'catch|Catch it back|Reach out and bring it in', 'throw|The whole throw|Elbow, step, arm'),
  // The whole body
  t(/burpee|cross ?-?fit|\bhiit\b|cardio|\bfit(ness|ter)?\b|weight|\bfat\b|\btone|in shape|health|stamina|endurance|condition|sweat|work ?-?out|exercise/i, 'Get fit', 'The whole body, no equipment.',
    'jumpingjack|Warm up|Arms all the way up', 'squat|Squat|Sit back, chest up', 'pushup|Push-up|Down slowly, straight back up', 'climber|Mountain climber|Knees in, quick', 'lunge|Lunge|One big step, straight down', 'plank|Plank|One straight line', 'running|Finish fast|Knees up, on the spot'),
  t(/strong|strength|muscle|\bbuff\b|\bbulk|\bgym\b|\blift(ing)?\b|power/i, 'Get strong', 'Push, pull, legs and middle.',
    'squat|Legs|Sit back, chest up', 'pushup|Push|Down slowly, straight back up', 'row|Pull|Elbows back', 'hinge|Hips|Push your hips back, back long', 'shoulderpress|Overhead|Arms all the way up', 'plank|Middle|One straight line', 'lunge|One leg at a time|One big step, straight down'),
];
