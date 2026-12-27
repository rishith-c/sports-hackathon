"""The motions we use, and which bone of the recording moves which bone of our people."""
# id: name on screen, file, start and end in seconds, and whether it is a cycle that repeats in place.
MOVES = {
    'broadjump': ('Broad jump', '83_42', 1.75, 4.0, False),
    'highjump': ('Jump straight up', '02_04', 0.0, 2.35, False),
    'tuckjump': ('Big jump', '16_03', 0.7, 2.8, False),
    'squat': ('Squat', '13_29', 31.75, 37.7, False),
    'jacks': ('Jumping jacks', '14_06', 0.15, 3.9, False),
    'kneelift': ('Knee lifts', '13_29', 23.5, 30.0, False),
    'twist': ('Twists', '13_29', 5.0, 9.6, False),
    'sidebend': ('Side bends', '14_06', 19.2, 26.4, False),
    'walk': ('Walk', '07_01', 0.2, 2.6, True),
    'run': ('Run', '09_01', 0.0, 1.2, True),
    'freethrow': ('Free throw', '124_04', 2.9, 5.7, False),
    'jumpshot': ('Jump shot', '124_05', 2.3, 4.7, False),
    'layup': ('Layup', '124_06', 1.4, 4.4, False),
    'dribble': ('Dribble', '06_13', 0.5, 6.0, False),
    'kick': ('Soccer kick', '10_01', 3.5, 6.3, False),
    'pitch': ('Baseball pitch', '124_01', 1.4, 5.0, False),
    'bat': ('Bat swing', '124_07', 1.6, 4.6, False),
    'golf': ('Golf swing', '64_01', 0.7, 3.7, False),
    'throw': ('Football throw', '33_01', 5.6, 8.3, False),
    'frisbee': ('Frisbee throw', '79_92', 0.8, 3.0, False),
    'boxing': ('Boxing', '13_17', 0.6, 9.4, False),
    'frontkick': ('Front kicks', '135_04', 2.2, 7.4, False),
    'jumpkick': ('Jump kick', '90_05', 0.9, 3.4, False),
    'spinkick': ('Spin kick', '87_01', 0.8, 3.5, False),
    'cartwheel': ('Cartwheel', '90_02', 2.2, 5.0, False),
    'backflip': ('Backflip', '87_04', 0.45, 1.8, False),
    'handstand': ('Handstand push-ups', '88_02', 14.9, 18.6, False),
    'breakdance': ('Breakdance', '85_10', 0.0, 5.9, False),
}

# Our bone: the bone it copies, and the joint that shows which way that bone points when standing still.
BONES = {'Hips': ('Hips', None), 'Spine': ('LowerBack', None), 'Spine1': ('Spine', None), 'Spine2': ('Spine1', None), 'Neck': ('Neck1', None), 'Head': ('Head', None)}
for s in ('Left', 'Right'):
    BONES |= {s + 'Shoulder': (s + 'Shoulder', None), s + 'Arm': (s + 'Arm', s + 'ForeArm'), s + 'ForeArm': (s + 'ForeArm', s + 'Hand'), s + 'Hand': (s + 'Hand', s + 'Hand'),
              s + 'UpLeg': (s + 'UpLeg', s + 'Leg'), s + 'Leg': (s + 'Leg', s + 'Foot'), s + 'Foot': (s + 'Foot', s + 'ToeBase'), s + 'ToeBase': (s + 'ToeBase', s + 'ToeBase')}
