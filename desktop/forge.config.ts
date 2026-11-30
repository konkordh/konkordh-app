import { MakerDeb } from "@electron-forge/maker-deb";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerZIP } from "@electron-forge/maker-zip";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import { VitePlugin } from "@electron-forge/plugin-vite";
import { PublisherGithub } from "@electron-forge/publisher-github";
import type { ForgeConfig } from "@electron-forge/shared-types";
import { FuseV1Options, FuseVersion } from "@electron/fuses";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// import { globSync } from "node:fs";

const STRINGS = {
  author: "Konkord",
  /**
   * Konkord: the Squirrel package and install folder (%LocalAppData%\Konkord);
   * changing it would install a second app beside the first and break updates
   */
  name: "Konkord",
  /** the name Windows shows (shortcuts, Start menu, Installed apps) */
  display: "Konkordh",
  execName: "konkord-desktop",
  // Konkord: Windows shows it as the installer's name (file properties,
  // Task Manager while installing): it said "Konkord, chat based on Stoat."
  description: "Konkordh",
};

/**
 * Konkord: our own icons (Stoat's notification badges were copied into
 * branding/badges when the assets submodule went away)
 */
const BRAND_DIR = "branding";

/**
 * Build targets for the desktop app
 */
const makers: ForgeConfig["makers"] = [
  new MakerSquirrel({
    name: STRINGS.name,
    // Konkord: "Installed apps" shows the title (the id stays STRINGS.name)
    title: STRINGS.display,
    authors: STRINGS.display,
    // todo: hoist this
    // Konkord: icon in "Installed apps", served next to the update feed
    iconUrl: `https://app.konkordh.com/desktop/icon.ico`,
    // todo: loadingGif
    setupIcon: `${BRAND_DIR}/icon.ico`,
    description: STRINGS.description,
    exe: `${STRINGS.execName}.exe`,
    setupExe: `${STRINGS.execName}-setup.exe`,
    copyright: "Copyright (C) 2025 Revolt Platforms LTD, 2026 Konkord",
  }),
  new MakerZIP({}),
  new MakerDeb({
    options: {
      name: STRINGS.execName,
      productName: STRINGS.name,
      description: STRINGS.description,
      icon: `${BRAND_DIR}/hicolor/512x512.png`,
      categories: ["Network"],
    },
  }),
];

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    name: STRINGS.name,
    executableName: STRINGS.execName,
    // Konkord: lists the programs playing audio (native/audio-helper, Windows only)
    extraResource:
      process.platform === "win32"
        ? ["native/audio-helper/konkord-audio-helper.exe"]
        : [],
    // Konkord: shown by Windows (firewall prompt "Publisher", file properties);
    // it defaulted to the upstream package author
    // Squirrel names the shortcuts (and their Start menu folder) from these
    win32metadata: {
      CompanyName: STRINGS.display,
      ProductName: STRINGS.display,
      FileDescription: STRINGS.display,
    },
    icon:
      process.platform === "darwin"
        ? `${BRAND_DIR}/icon.icns`
        : `${BRAND_DIR}/icon`,
    // Konkord: the macOS build holds both processors in one app. The key
    // hook's ready-made binaries (one per processor) are copied whole into
    // both halves, and the merge refuses binaries that are the same on both
    // sides unless they are listed here
    osxUniversal: {
      x64ArchFiles: "**/uiohook-napi/prebuilds/darwin-*/*.node",
    },
    // Konkord: what macOS shows when it asks the person to let the app use
    // each of these (Electron's own texts are in English and say "This app")
    extendInfo: {
      NSMicrophoneUsageDescription:
        "O Konkordh usa o microfone para você falar nas calls.",
      NSCameraUsageDescription:
        "O Konkordh usa a câmera quando você liga o vídeo numa call.",
      NSAudioCaptureUsageDescription:
        "O Konkordh capta o som do computador quando você transmite a tela com som.",
    },
    // extraResource: [
    //   // include all the asset files
    //   ...globSync(ASSET_DIR + "/**/*"),
    // ],
  },
  rebuildConfig: {},
  makers,
  hooks: {
    // Copy the node-pipewire dist to the app on linux
    packageAfterCopy: async (_config, buildPath, _version, platform) => {
      // Konkord: global push to talk hook (prebuilt binaries, no compiler needed)
      for (const [pkg, files] of [
        ["uiohook-napi", ["dist", "prebuilds", "package.json", "LICENSE"]],
        // audio of single programs (Windows process loopback; nothing for macOS)
        ...(platform === "darwin"
          ? []
          : ([
              [
                "loopback-capture",
                ["dist", "prebuilds", "package.json", "LICENSE"],
              ],
            ] as const)),
        ["bindings", ["bindings.js", "package.json", "LICENSE.md"]],
        ["file-uri-to-path", ["index.js", "package.json", "LICENSE"]],
        [
          "node-gyp-build",
          ["index.js", "node-gyp-build.js", "package.json", "LICENSE"],
        ],
      ] as const) {
        for (const file of files) {
          const from = path.join("node_modules", pkg, file);
          if (fs.existsSync(from)) {
            fs.cpSync(from, path.join(buildPath, "node_modules", pkg, file), {
              recursive: true,
            });
          }
        }
      }

      if (platform === "linux") {
        // Copy only the files we need to run the code, which is dist, LICENSE, and package.json
        fs.cpSync(
          "node_modules/node-pipewire/dist",
          path.join(buildPath, "node_modules/node-pipewire/dist"),
          { recursive: true },
        );
        fs.cpSync(
          "node_modules/node-pipewire/LICENSE",
          path.join(buildPath, "node_modules/node-pipewire/LICENSE"),
          { recursive: true },
        );
        fs.cpSync(
          "node_modules/node-pipewire/package.json",
          path.join(buildPath, "node_modules/node-pipewire/package.json"),
          { recursive: true },
        );
      }
    },
    // Konkord: no Apple signature (no developer account). A Mac with Apple's
    // own processor refuses an app whose signature doesn't match its files,
    // and the fuses and the merge of the two processors change files after
    // the packager signs: the finished app is signed again "ad hoc" (no
    // identity). People still allow it once on their Mac.
    postPackage: async (_config, result) => {
      if (result.platform !== "darwin") return;
      for (const dir of result.outputPaths) {
        const bundle = path.join(dir, `${STRINGS.name}.app`);
        if (!fs.existsSync(bundle)) continue;
        execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle], {
          stdio: "inherit",
        });
        try {
          execFileSync(
            "codesign",
            ["--verify", "--deep", "--verbose=2", bundle],
            {
              stdio: "inherit",
            },
          );
        } catch {
          console.warn(
            "codesign --verify failed: the app may not open on a Mac",
          );
        }
      }
    },
  },
  plugins: [
    {
      name: "@electron-forge/plugin-auto-unpack-natives",
      config: {},
    },
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: "src/main.ts",
          config: "vite.main.config.ts",
          target: "main",
        },
        {
          // Konkord: utility process capturing single programs' audio
          entry: "src/appAudioWorker.ts",
          config: "vite.main.config.ts",
          target: "main",
        },
        {
          entry: "src/preload.ts",
          config: "vite.preload.config.ts",
          target: "preload",
        },
      ],
      renderer: [],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      // Konkord: by default the half of the macOS app for Apple's processor
      // is signed again here and the Intel half isn't, and the merge of the
      // two refuses halves that differ (first build on GitHub).
      // The finished app is signed once, in postPackage above.
      resetAdHocDarwinSignature: false,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
  publishers: [
    new PublisherGithub({
      repository: {
        owner: "konkordh",
        name: "konkordh",
      },
      // the desktop app lives in desktop/ of the konkord repo; its releases
      // are tagged apart from the web's
      tagPrefix: "desktop-v",
      // releases are the download page for macOS/Linux builds
      draft: false,
    }),
  ],
};

export default config;
