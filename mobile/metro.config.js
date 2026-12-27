const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
const shared = path.resolve(__dirname, '../web/src');

// The phone runs the web app's plain TypeScript (contract, reps, game). Only that folder is watched.
config.watchFolders = [...config.watchFolders, shared];

// Packages that shared code imports always come from mobile/node_modules, never web/node_modules,
// so there is one copy of each in the app.
config.resolver.resolveRequest = (context, name, platform) => {
  const fromShared = context.originModulePath.startsWith(shared + path.sep);
  const isPackage = !name.startsWith('.') && !path.isAbsolute(name);
  return context.resolveRequest(
    fromShared && isPackage ? { ...context, originModulePath: path.join(__dirname, 'package.json') } : context,
    name,
    platform
  );
};

module.exports = config;
