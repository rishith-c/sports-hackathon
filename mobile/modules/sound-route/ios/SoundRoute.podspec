Pod::Spec.new do |s|
  s.name           = 'SoundRoute'
  s.version        = '1.0.0'
  s.summary        = 'Where the sound goes, for Somatic'
  s.description    = 'Where the sound goes, for Somatic'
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
