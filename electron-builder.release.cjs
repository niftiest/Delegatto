// Build settings for public releases: the same as package.json's "build", plus Electron fuses
// that stop anything else on the PC from running code inside Delegatto. Local builds
// (npm run dist / dist:dir) leave these on, so a test copy can still be debugged.
const base = require('./package.json').build

module.exports = {
  ...base,
  electronFuses: {
    // `ELECTRON_RUN_AS_NODE=1 Delegatto.exe script.js` would run any script as Delegatto.
    runAsNode: false,
    // NODE_OPTIONS could load code into the app at startup.
    enableNodeOptionsEnvironmentVariable: false,
    // `--inspect` / `--inspect-brk` would open a debugger anyone on the PC could attach to.
    enableNodeCliInspectArguments: false
  }
}
