// Konkord: everything that points at our own infrastructure lives here

// Web client loaded by the app; deploying the web updates every desktop install
export const KONKORD_URL = "https://app.konkordh.com/";

// Addresses the app loaded before this one: what they left on disk is cleared
// once (native/cacheCleanup.ts)
export const OLD_KONKORD_ORIGINS: string[] = [];

// Static update feed on the same server,
// laid out as <UPDATE_URL>/<platform>/<arch>/ like update-electron-app expects
export const UPDATE_URL = new URL("desktop", KONKORD_URL).toString();

// Where every system's installer is: macOS and Linux have no updater, the
// app sends people here when the site says it is too old
export const DOWNLOAD_PAGE =
  "https://github.com/konkordh/konkordh/releases/latest";

// The newest public release, as GitHub describes it (tag and files): how the
// macOS and Linux apps learn there is a version to download
// (native/newVersion.ts)
export const LATEST_RELEASE_API =
  "https://api.github.com/repos/konkordh/konkordh/releases/latest";
