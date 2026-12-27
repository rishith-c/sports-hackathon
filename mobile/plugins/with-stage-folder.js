const { withXcodeProject } = require('expo/config-plugins');

/** Puts assets/stage inside the app as a real folder, so the page can load the .bin files next to it with no network. */
module.exports = (config) =>
  withXcodeProject(config, (c) => {
    const project = c.modResults;
    const { firstProject } = project.getFirstProject();
    const objects = project.hash.project.objects;
    const already = Object.values(objects.PBXFileReference).some((f) => f.path === '"../assets/stage"');
    if (already) return c;

    const ref = project.generateUuid();
    const build = project.generateUuid();
    objects.PBXFileReference[ref] = { isa: 'PBXFileReference', lastKnownFileType: 'folder', name: 'stage', path: '"../assets/stage"', sourceTree: 'SOURCE_ROOT' };
    objects.PBXFileReference[`${ref}_comment`] = 'stage';
    objects.PBXBuildFile[build] = { isa: 'PBXBuildFile', fileRef: ref, fileRef_comment: 'stage' };
    objects.PBXBuildFile[`${build}_comment`] = 'stage in Resources';
    project.pbxResourcesBuildPhaseObj(project.getFirstTarget().uuid).files.push({ value: build, comment: 'stage in Resources' });
    project.getPBXGroupByKey(firstProject.mainGroup).children.push({ value: ref, comment: 'stage' });
    return c;
  });
