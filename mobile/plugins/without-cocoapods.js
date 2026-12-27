const { withPodfile, withXcodeProject } = require('expo/config-plugins');

/**
 * The app builds with Swift Package Manager, so nobody needs CocoaPods or Ruby.
 * This takes out what the project template adds for CocoaPods. `npm run setup:ios` then adds the Swift packages.
 */
module.exports = (config) => {
  config = withPodfile(config, (c) => {
    c.modResults.contents = '# Not used: this app builds with Swift Package Manager. See mobile/README.md.\n';
    return c;
  });
  return withXcodeProject(config, (c) => {
    const { PBXShellScriptBuildPhase: scripts, PBXNativeTarget: targets } = c.modResults.hash.project.objects;
    const pods = Object.keys(scripts).filter((id) => scripts[id].name?.includes('[CP]'));
    for (const id of pods) {
      delete scripts[id];
      delete scripts[`${id}_comment`];
    }
    for (const t of Object.values(targets)) {
      if (t.buildPhases) t.buildPhases = t.buildPhases.filter((p) => !pods.includes(p.value));
    }
    return c;
  });
};
