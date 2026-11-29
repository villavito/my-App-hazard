// Expo config plugin: on Windows, put every module's native (CMake) build
// folder under %USERPROFILE%\.cxx\<module> instead of
// node_modules\<lib>\android\.cxx.
//
// Why: react-native-reanimated's object files end up at
//   <project>\node_modules\react-native-reanimated\android\.cxx\RelWithDebInfo\<hash>\<abi>\
//     CMakeFiles\reanimated.dir\C_\<project>\node_modules\react-native-reanimated\Common\...\X.cpp.o
// which passes Windows' path limit when the project lives somewhere like
// C:\Users\<name>\Desktop\<project>, and the build fails with
//   ninja: error: mkdir(...): No such file or directory
// The SDK's ninja (1.10) can't use long paths even with LongPathsEnabled, so
// the build folder is shortened instead. Other OSes are left untouched.
//
// Injected into settings.gradle (gradle.beforeProject), not the root
// build.gradle: some library projects are configured before the root build
// script runs, and by then AGP refuses the change ("too late to set
// buildStagingDirectory").
//
// A short build folder isn't always enough. react-native-gesture-handler 3
// has C++ files nested so deeply that the app's codegen object file
//   ...\.cxx\app\...\arm64-v8a\rngesturehandler_codegen_autolinked_build\
//     CMakeFiles\react_codegen_rngesturehandler_codegen.dir\C_\<project>\
//     node_modules\react-native-gesture-handler\shared\shadowNodes\...\
//     RNGestureHandlerDetectorShadowNode.cpp.o
// is ~340 characters, and ninja fails with "Filename longer than 260
// characters". CMake can shorten such paths itself (it swaps the long
// middle part for a hash) once one would pass CMAKE_OBJECT_PATH_MAX, but
// Expo's Gradle plugin raises that limit to 1024 for every module, which
// turns the shortening off. So on Windows set Expo's
// `expo.android.cmakeObjectPathMax` property back to 250 (CMake's own
// Windows default, under ninja's 260). A library that passes its own value
// keeps it (reanimated uses 200).
const { withGradleProperties, withSettingsGradle } = require("expo/config-plugins");

const MARKER = "// @generated withShortNativeBuildPath";
const OBJECT_PATH_MAX_KEY = "expo.android.cmakeObjectPathMax";
const OBJECT_PATH_MAX = "250";

const SNIPPET = `
${MARKER}
if (System.getProperty("os.name").toLowerCase().contains("windows")) {
    def shortCxxRoot = new File(System.getProperty("user.home"), ".cxx")
    gradle.beforeProject { p ->
        ["com.android.library", "com.android.application"].each { pluginId ->
            p.plugins.withId(pluginId) {
                p.android.externalNativeBuild.cmake.buildStagingDirectory =
                    new File(shortCxxRoot, p.name)
            }
        }
    }
}
`;

module.exports = function withShortNativeBuildPath(config) {
  config = withSettingsGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") {
      throw new Error("withShortNativeBuildPath only supports a Groovy settings.gradle");
    }
    if (!cfg.modResults.contents.includes(MARKER)) {
      cfg.modResults.contents += SNIPPET;
    }
    return cfg;
  });

  // The android folder is generated on the machine that builds it, so
  // checking the OS at prebuild time is checking the build machine.
  if (process.platform !== "win32") return config;
  const comment =
    "Windows: let CMake shorten long object file paths (plugins/withShortNativeBuildPath.js)";
  return withGradleProperties(config, (cfg) => {
    // Replace, not append, so prebuilding again doesn't stack copies.
    cfg.modResults = cfg.modResults.filter(
      (item) =>
        !(item.type === "property" && item.key === OBJECT_PATH_MAX_KEY) &&
        !(item.type === "comment" && item.value === comment),
    );
    cfg.modResults.push(
      { type: "comment", value: comment },
      { type: "property", key: OBJECT_PATH_MAX_KEY, value: OBJECT_PATH_MAX },
    );
    return cfg;
  });
};
