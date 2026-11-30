/* eslint-disable no-undef */
/* eslint-disable @typescript-eslint/no-require-imports */

// Konkord: started from a folder written with a lowercase drive letter
// ("c:\..." is what VS Code's terminals give), Panda takes our own config
// for someone else's and drops `include`: the build dies with
// "ctx.config.include is not iterable"
const cwd = process.cwd();
if (process.platform === "win32" && /^[a-z]:/.test(cwd))
  process.chdir(cwd[0].toUpperCase() + cwd.slice(1));

module.exports = {
  plugins: [require("@pandacss/dev/postcss")()],
};
