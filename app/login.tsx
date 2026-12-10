import { Ionicons } from "@expo/vector-icons";
import Constants, { AppOwnership } from "expo-constants";
import { useRouter } from "expo-router";
import {
  type ComponentRef,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  type TurboModule,
  TurboModuleRegistry,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useAuth } from "../contexts/AuthContext";
import {
  applyRememberMe,
  friendlyAuthError,
  signInUser,
  signInWithGooglePopup,
  signInWithGoogleToken,
} from "../services/authService";
import { showAlert } from "../utils/crossPlatformAlert";
import { dashboardRouteFor } from "../utils/dashboardRoute";
import { isInAppBrowser, openInRealBrowser } from "../utils/inAppBrowser";
import { useColorScheme } from "../utils/useColorScheme";

let googleSigninConfigured = false;

// The URL's ?google flag never changes while the page is open.
const subscribeToNothing = () => () => {};
const hasGoogleHandoffFlag = () =>
  Platform.OS === "web" &&
  new URLSearchParams(window.location.search).has("google");
// False while the pre-built web page is being taken over, true after. Icons
// wait for it: an icon font loading part-way through broke that hand-over.
const isClient = () => true;
const isServer = () => false;

const BLUE = "#2563eb";

// Google's "G", in its own colours.
function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18">
      <Path
        fill="#EA4335"
        d="M9 3.48c1.69 0 2.83.73 3.48 1.34l2.54-2.48C13.46.89 11.43 0 9 0 5.48 0 2.44 2.02.96 4.96l2.91 2.26C4.6 5.05 6.62 3.48 9 3.48z"
      />
      <Path
        fill="#4285F4"
        d="M17.64 9.2c0-.74-.06-1.28-.19-1.84H9v3.34h4.96c-.1.83-.64 2.08-1.84 2.92l2.84 2.2c1.7-1.57 2.68-3.88 2.68-6.62z"
      />
      <Path
        fill="#FBBC05"
        d="M3.88 10.78A5.54 5.54 0 0 1 3.58 9c0-.62.11-1.22.29-1.78L.96 4.96A9.008 9.008 0 0 0 0 9c0 1.45.35 2.82.96 4.04l2.92-2.26z"
      />
      <Path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.84-2.2c-.76.53-1.78.9-3.12.9-2.38 0-4.4-1.57-5.12-3.74L.97 13.04C2.45 15.98 5.48 18 9 18z"
      />
    </Svg>
  );
}

export default function LoginScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // Web only: whether the sign-in outlives closing the browser.
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  // True when Messenger/Facebook's built-in browser handed this screen over
  // to the real browser for Google sign-in (see handleGoogleLogin). The page
  // is pre-rendered at build time without the URL, hence the server value.
  const showGoogleHint = useSyncExternalStore(
    subscribeToNothing,
    hasGoogleHandoffFlag,
    () => false,
  );
  const showIcons = useSyncExternalStore(subscribeToNothing, isClient, isServer);
  const router = useRouter();
  const { refreshUserRole } = useAuth();
  const isExpoGo = Constants.appOwnership === AppOwnership.Expo;
  const hasGoogleClientId =
    Platform.OS === "ios"
      ? Boolean(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID)
      : Platform.OS === "android"
        ? Boolean(process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID)
        : Boolean(process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID);
  const hasGoogleWebClientId = Boolean(
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  );

  const colors = {
    page: isDark ? "#000000" : "#f5f8fb",
    card: isDark ? "#1a1a1a" : "#ffffff",
    border: isDark ? "#2a2a2a" : "#e2e5e9",
    field: isDark ? "#111111" : "#ffffff",
    fieldBorder: isDark ? "#333333" : "#d9dde3",
    text: isDark ? "#ffffff" : "#0f172a",
    body: isDark ? "#cbd5e1" : "#475569",
    muted: isDark ? "#9ca3af" : "#6b7280",
    link: isDark ? "#60a5fa" : BLUE,
  };

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.page,
    },
    scroll: {
      flexGrow: 1,
      justifyContent: "center",
      alignItems: "center",
      padding: 20,
    },
    card: {
      width: "100%",
      maxWidth: 400,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      paddingHorizontal: 28,
      paddingVertical: 32,
      boxShadow: isDark ? undefined : "0px 10px 30px rgba(15, 23, 42, 0.08)",
    },
    title: {
      fontSize: 26,
      fontWeight: "800",
      color: colors.text,
      textAlign: "center",
    },
    subtitle: {
      fontSize: 14,
      color: colors.body,
      textAlign: "center",
      marginTop: 6,
      marginBottom: 26,
    },
    label: {
      fontSize: 13,
      fontWeight: "600",
      color: colors.text,
      marginBottom: 7,
    },
    labelSpaced: {
      marginTop: 16,
    },
    field: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: colors.field,
      borderWidth: 1,
      borderColor: colors.fieldBorder,
      borderRadius: 8,
      paddingHorizontal: 12,
      minHeight: 44,
    },
    fieldIcon: {
      width: 18,
    },
    fieldInput: {
      flex: 1,
      paddingVertical: 11,
      fontSize: 14,
      color: colors.text,
      ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}),
    },
    eyeButton: {
      padding: 4,
    },
    optionsRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 14,
    },
    remember: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    checkbox: {
      width: 16,
      height: 16,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.fieldBorder,
      backgroundColor: colors.field,
      alignItems: "center",
      justifyContent: "center",
    },
    checkboxOn: {
      backgroundColor: BLUE,
      borderColor: BLUE,
    },
    rememberText: {
      fontSize: 13,
      color: colors.text,
    },
    link: {
      fontSize: 13,
      fontWeight: "600",
      color: colors.link,
    },
    primaryButton: {
      backgroundColor: BLUE,
      borderRadius: 8,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 20,
    },
    disabled: {
      opacity: 0.6,
    },
    primaryButtonText: {
      color: "#ffffff",
      fontSize: 15,
      fontWeight: "600",
    },
    divider: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      marginTop: 22,
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: colors.border,
    },
    dividerText: {
      fontSize: 12,
      color: colors.muted,
    },
    googleHintText: {
      color: colors.link,
      fontSize: 14,
      fontWeight: "600",
      textAlign: "center",
      marginTop: 14,
    },
    googleButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.fieldBorder,
      borderRadius: 8,
      minHeight: 44,
      marginTop: 16,
    },
    googleButtonText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: "600",
    },
    googleSetupText: {
      color: colors.muted,
      fontSize: 12,
      textAlign: "center",
      marginTop: 10,
    },
    signupRow: {
      flexDirection: "row",
      justifyContent: "center",
      flexWrap: "wrap",
      marginTop: 22,
    },
    signupText: {
      fontSize: 13,
      color: colors.body,
    },
    footer: {
      fontSize: 11,
      color: colors.muted,
      textAlign: "center",
      marginTop: 14,
    },
  });

  const navigateByRole = useCallback(
    (role: "user" | "admin" | "super_admin") => {
      router.push(dashboardRouteFor(role));
    },
    [router],
  );

  const startNativeGoogleSignIn = useCallback(async () => {
    if (!TurboModuleRegistry.get<TurboModule>("RNGoogleSignin")) {
      showAlert(
        "Development Build Required",
        "This app build does not include Google Sign-In. Rebuild and reinstall the development or production app.",
      );
      return;
    }

    setLoading(true);
    setGoogleLoading(true);
    try {
      const googleSignIn =
        await import("@react-native-google-signin/google-signin");
      if (!googleSigninConfigured) {
        googleSignIn.GoogleSignin.configure({
          webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
          ...(Platform.OS === "ios" &&
          process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
            ? {
                iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
              }
            : {}),
        });
        googleSigninConfigured = true;
      }

      await googleSignIn.GoogleSignin.hasPlayServices({
        showPlayServicesUpdateDialog: true,
      });
      const response = await googleSignIn.GoogleSignin.signIn();
      if (!googleSignIn.isSuccessResponse(response)) return;

      const idToken = response.data.idToken;
      if (!idToken) {
        throw new Error(
          "Google did not return an ID token. Check the Web OAuth client ID configuration.",
        );
      }

      const result = await signInWithGoogleToken(idToken);
      if (result.success) {
        await refreshUserRole();
        navigateByRole(result.user.role);
      } else {
        showAlert("Google Sign-In Error", result.error);
      }
    } catch (error: unknown) {
      const code =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : undefined;
      showAlert(
        "Google Sign-In Error",
        friendlyAuthError(
          code,
          error instanceof Error
            ? error.message
            : "Google sign-in failed. Please try again.",
        ),
      );
    } finally {
      setLoading(false);
      setGoogleLoading(false);
    }
  }, [navigateByRole, refreshUserRole]);

  const handleGoogleLogin = () => {
    if (Platform.OS === "web") {
      // Google refuses OAuth inside in-app browsers (Messenger, Facebook,
      // Instagram, LINE, TikTok...) and shows a bare "400 malformed" page, so
      // reopen this screen in the phone's real browser instead, where the
      // `google` flag tells the user to tap the button once more (the Google
      // popup needs a fresh tap there).
      if (isInAppBrowser()) {
        void openInRealBrowser("/login?google=1").then((handedOff) => {
          if (!handedOff) {
            showAlert(
              "Open in your browser",
              "Google sign-in doesn't work inside this app's built-in browser. Tap the ••• (or ⋮) menu at the top and choose \"Open in browser\" (Chrome or Safari), then tap Continue with Google again. You can also sign in with email and password here.",
            );
          }
        });
        return;
      }
      setLoading(true);
      setGoogleLoading(true);
      void (async () => {
        try {
          const result = await signInWithGooglePopup();
          if (result.success) {
            await applyRememberMe(remember);
            await refreshUserRole();
            navigateByRole(result.user.role);
          } else if (
            !("code" in result) ||
            result.code !== "auth/popup-closed-by-user"
          ) {
            showAlert("Google Sign-In Error", result.error);
          }
        } catch (error: any) {
          showAlert(
            "Google Sign-In Error",
            friendlyAuthError(error?.code, error?.message),
          );
        } finally {
          setLoading(false);
          setGoogleLoading(false);
        }
      })();
      return;
    }

    if (isExpoGo) {
      showAlert(
        "Development Build Required",
        "Google sign-in on mobile requires this app's development or production build. Expo Go does not include the native Google Sign-In module.",
      );
      return;
    }

    if (!hasGoogleClientId) {
      showAlert(
        "Google Sign-In Unavailable",
        "Configure the Google OAuth client ID for this platform.",
      );
      return;
    }

    if (!hasGoogleWebClientId) {
      showAlert(
        "Google Sign-In Unavailable",
        "Configure the Google Web OAuth client ID to enable Firebase sign-in.",
      );
      return;
    }

    void startNativeGoogleSignIn();
  };

  const handleLogin = async () => {
    if (loading) return;
    if (!email || !password) {
      showAlert("Error", "Please fill in all fields");
      return;
    }

    setLoading(true);
    try {
      const result = await signInUser(email, password);

      if (result.success) {
        await applyRememberMe(remember);
        // Sign-in can fill in an admin's agency after AuthContext already
        // loaded the role, so reload it before the admin screens read it.
        await refreshUserRole();
        showAlert(
          "Success",
          `Welcome back! You are logged in as ${result.user.role}`,
        );
        // Navigate based on user role
        navigateByRole(result.user.role);
      } else {
        showAlert("Login Error", result.error || "Login failed");
      }
    } catch (error: any) {
      showAlert("Login Error", friendlyAuthError(error?.code, error?.message));
    } finally {
      setLoading(false);
    }
  };

  const googleDisabled = loading || !hasGoogleClientId || !hasGoogleWebClientId;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <Text style={styles.title}>Welcome back</Text>
          <Text style={styles.subtitle}>Sign in to continue to your dashboard</Text>

          <Text style={styles.label}>Email Address</Text>
          <View style={styles.field}>
            <View style={styles.fieldIcon}>
              {showIcons ? (
                <Ionicons name="mail-outline" size={18} color={colors.muted} />
              ) : null}
            </View>
            <TextInput
              style={styles.fieldInput}
              placeholder="Enter your email"
              placeholderTextColor={colors.muted}
              value={email}
              // Emails never contain whitespace; stripping it also stops pasted
              // multi-line text from stretching the field on Android.
              onChangeText={(text) => setEmail(text.replace(/\s/g, ""))}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="next"
              onSubmitEditing={() => passwordInput.current?.focus()}
              multiline={false}
              numberOfLines={1}
              accessibilityLabel="Email address"
            />
          </View>

          <Text style={[styles.label, styles.labelSpaced]}>Password</Text>
          <View style={styles.field}>
            <View style={styles.fieldIcon}>
              {showIcons ? (
                <Ionicons name="lock-closed-outline" size={18} color={colors.muted} />
              ) : null}
            </View>
            <TextInput
              ref={passwordInput}
              style={styles.fieldInput}
              placeholder="Enter your password"
              placeholderTextColor={colors.muted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={handleLogin}
              multiline={false}
              numberOfLines={1}
              accessibilityLabel="Password"
            />
            <TouchableOpacity
              style={styles.eyeButton}
              onPress={() => setShowPassword(!showPassword)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? "Hide password" : "Show password"}
            >
              {showIcons ? (
                <Ionicons
                  name={showPassword ? "eye-off-outline" : "eye-outline"}
                  size={20}
                  color={colors.muted}
                />
              ) : (
                <View style={{ width: 20, height: 20 }} />
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.optionsRow}>
            {/* Phones always stay signed in, like other apps. */}
            {Platform.OS === "web" ? (
              <Pressable
                style={styles.remember}
                onPress={() => setRemember(!remember)}
                role="checkbox"
                aria-checked={remember}
                accessibilityLabel="Remember me"
              >
                <View style={[styles.checkbox, remember && styles.checkboxOn]}>
                  {remember && showIcons ? (
                    <Ionicons name="checkmark" size={12} color="#ffffff" />
                  ) : null}
                </View>
                <Text style={styles.rememberText}>Remember me</Text>
              </Pressable>
            ) : (
              <View />
            )}
            <TouchableOpacity
              onPress={() => router.push("/forgot-password")}
              accessibilityRole="link"
            >
              <Text style={styles.link}>Forgot Password?</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.primaryButton, loading && styles.disabled]}
            onPress={handleLogin}
            disabled={loading}
            accessibilityRole="button"
          >
            {loading && !googleLoading ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.primaryButtonText}>Sign In</Text>
            )}
          </TouchableOpacity>

          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or continue with</Text>
            <View style={styles.dividerLine} />
          </View>

          {showGoogleHint ? (
            <Text style={styles.googleHintText}>
              Tap “Continue with Google” below to finish signing in.
            </Text>
          ) : null}

          <TouchableOpacity
            style={[styles.googleButton, googleDisabled && styles.disabled]}
            onPress={handleGoogleLogin}
            disabled={googleDisabled}
            accessibilityRole="button"
          >
            {googleLoading ? (
              <ActivityIndicator color={colors.text} />
            ) : (
              <>
                <GoogleLogo />
                <Text style={styles.googleButtonText}>Continue with Google</Text>
              </>
            )}
          </TouchableOpacity>
          {Platform.OS !== "web" && isExpoGo ? (
            <Text style={styles.googleSetupText}>
              Google sign-in requires the app&apos;s development or production
              build; it is not supported in Expo Go.
            </Text>
          ) : Platform.OS !== "web" && !hasGoogleClientId ? (
            <Text style={styles.googleSetupText}>
              Google sign-in needs OAuth client IDs for this platform.
            </Text>
          ) : null}

          <View style={styles.signupRow}>
            <Text style={styles.signupText}>Don&apos;t have an account? </Text>
            <TouchableOpacity
              onPress={() => router.push("/signup")}
              accessibilityRole="link"
            >
              <Text style={styles.link}>Sign Up</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.footer}>
            Keep your password private. Never share it with anyone.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
