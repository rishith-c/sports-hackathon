Pod::Spec.new do |s|
  s.name           = 'GoalAi'
  s.version        = '1.0.0'
  s.summary        = 'Goal text to a training path with Apple\'s on-device model'
  s.description    = 'Goal text to a training path with Apple\'s on-device model'
  s.license        = 'MIT'
  s.author         = 'Somatic'
  s.homepage       = 'https://github.com/expo/expo'
  s.platforms      = { :ios => '26.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
