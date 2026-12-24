Pod::Spec.new do |s|
  s.name = 'HungryDetailToolbar'
  s.version = '1.0.0'
  s.summary = 'Native iOS toolbar for Hungry detail actions'
  s.homepage = 'https://usehungry.com'
  s.license = { :type => 'UNLICENSED' }
  s.author = 'Hungry'
  s.platform = :ios, '16.4'
  s.source = { :path => '.' }
  s.source_files = '**/*.swift'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
end
