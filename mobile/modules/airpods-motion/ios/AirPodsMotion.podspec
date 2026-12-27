Pod::Spec.new do |s|
  s.name           = 'AirPodsMotion'
  s.version        = '1.0.0'
  s.summary        = 'AirPods motion for Somatic'
  s.description    = 'AirPods motion for Somatic'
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
