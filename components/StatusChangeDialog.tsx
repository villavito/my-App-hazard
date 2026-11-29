import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

// A pop-up in the middle of the screen for changing a report's status:
// it asks first, shows that it's saving, then says it worked (or didn't).
// It replaces the browser's own confirm box, which sits at the top of the
// page on the web and looks nothing like the app.

export type StatusChoice = {
  key: string;
  label: string;
  color: string;
  icon: keyof typeof Ionicons.glyphMap;
};

export type StatusSaveResult = "saved" | "saved-not-notified" | "failed";

// Render it only while a status is picked, keyed by that status, so every
// pop-up starts at the question.
type Props = {
  /** The status the admin tapped. */
  target: StatusChoice;
  /** Label of the report's status before the change, e.g. "Pending". */
  currentLabel: string;
  /** Whether a reporter account will get a notification. */
  hasReporter: boolean;
  isDark: boolean;
  onSave: () => Promise<StatusSaveResult>;
  onClose: () => void;
};

type Phase = "confirm" | "saving" | StatusSaveResult;

const AUTO_CLOSE_MS = 2500;
// A save that takes this long is probably waiting for the internet. Firestore
// keeps trying for as long as that takes, so the pop-up must be closable.
const SLOW_SAVE_MS = 8000;

export function StatusChangeDialog({
  target,
  currentLabel,
  hasReporter,
  isDark,
  onSave,
  onClose,
}: Props) {
  const [phase, setPhase] = useState<Phase>("confirm");

  // Kept in a ref so the page re-rendering doesn't restart the timer below.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // A plain success closes by itself; anything to read stays until OK.
  useEffect(() => {
    if (phase !== "saved") return;
    const timer = setTimeout(() => onCloseRef.current(), AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (phase !== "saving") return;
    const timer = setTimeout(() => setSlow(true), SLOW_SAVE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const save = async () => {
    setSlow(false);
    setPhase("saving");
    setPhase(await onSave());
  };

  const stuck = phase === "saving" && slow;
  const locked = phase === "saving" && !slow;
  const close = () => {
    if (!locked) onClose();
  };

  const colors = {
    card: isDark ? "#1a1a2e" : "#ffffff",
    title: isDark ? "#ffffff" : "#1a1a2e",
    text: isDark ? "#b8b8c8" : "#555555",
    cancelBg: isDark ? "#2a2a4e" : "#f0f0f5",
    cancelText: isDark ? "#dddddd" : "#333333",
  };

  const styles = StyleSheet.create({
    backdrop: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 24,
      backgroundColor: "rgba(0, 0, 0, 0.55)",
    },
    card: {
      width: "100%",
      maxWidth: 360,
      alignItems: "center",
      paddingHorizontal: 24,
      paddingTop: 28,
      paddingBottom: 20,
      borderRadius: 20,
      backgroundColor: colors.card,
      boxShadow: "0px 12px 32px rgba(0, 0, 0, 0.3)",
    },
    iconCircle: {
      width: 68,
      height: 68,
      borderRadius: 34,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 16,
    },
    title: {
      fontSize: 19,
      fontWeight: "700",
      color: colors.title,
      textAlign: "center",
      marginBottom: 8,
    },
    message: {
      fontSize: 14,
      lineHeight: 21,
      color: colors.text,
      textAlign: "center",
    },
    strong: {
      fontWeight: "700",
    },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      marginBottom: 10,
    },
    pillText: {
      fontSize: 12,
      fontWeight: "700",
      textTransform: "uppercase",
    },
    warning: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginTop: 12,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: "#FF950020",
    },
    warningText: {
      flexShrink: 1,
      fontSize: 13,
      color: "#C77700",
    },
    buttons: {
      flexDirection: "row",
      gap: 10,
      alignSelf: "stretch",
      marginTop: 22,
    },
    button: {
      flex: 1,
      minHeight: 46,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
    },
    buttonText: {
      fontSize: 15,
      fontWeight: "700",
    },
  });

  const asking = phase === "confirm" || phase === "saving";
  const failed = phase === "failed";

  let icon: keyof typeof Ionicons.glyphMap;
  let iconColor: string;
  if (asking) {
    icon = target.icon;
    iconColor = target.color;
  } else if (failed) {
    icon = "alert-circle";
    iconColor = "#FF3B30";
  } else {
    icon = "checkmark-circle";
    iconColor = "#34C759";
  }

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={close}
    >
      <Pressable style={styles.backdrop} onPress={close}>
        {/* Taps on the card itself mustn't fall through and close it. */}
        <Pressable
          style={styles.card}
          onPress={() => {}}
          accessibilityRole="alert"
          accessibilityViewIsModal
        >
          <View
            style={[styles.iconCircle, { backgroundColor: iconColor + "22" }]}
          >
            <Ionicons name={icon} size={38} color={iconColor} />
          </View>

          {stuck ? (
            <>
              <Text style={styles.title}>Still saving...</Text>
              <Text style={styles.message}>
                Your internet connection seems slow. You can close this: the
                change finishes saving once you are back online, as long as the
                app stays open.
              </Text>
            </>
          ) : asking ? (
            <>
              <Text style={styles.title}>Mark as {target.label}?</Text>
              <Text style={styles.message}>
                This report will change from{" "}
                <Text style={styles.strong}>{currentLabel}</Text> to{" "}
                <Text style={[styles.strong, { color: target.color }]}>
                  {target.label}
                </Text>
                .{hasReporter ? " The reporter will be notified." : ""}
              </Text>
            </>
          ) : failed ? (
            <>
              <Text style={styles.title}>{"Couldn't update status"}</Text>
              <Text style={styles.message}>
                Nothing was changed. Check your internet connection and try
                again.
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.title}>Status updated</Text>
              <View
                style={[styles.pill, { backgroundColor: target.color + "22" }]}
              >
                <Ionicons name={target.icon} size={14} color={target.color} />
                <Text style={[styles.pillText, { color: target.color }]}>
                  {target.label}
                </Text>
              </View>
              <Text style={styles.message}>
                This report is now {target.label}.
                {hasReporter && phase === "saved"
                  ? " The reporter has been notified."
                  : ""}
              </Text>
              {phase === "saved-not-notified" ? (
                <View style={styles.warning}>
                  <Ionicons name="warning-outline" size={16} color="#C77700" />
                  <Text style={styles.warningText}>
                    {"The reporter couldn't be notified."}
                  </Text>
                </View>
              ) : null}
            </>
          )}

          <View style={styles.buttons}>
            {asking || failed ? (
              <>
                <TouchableOpacity
                  style={[
                    styles.button,
                    { backgroundColor: colors.cancelBg },
                    locked && { opacity: 0.5 },
                  ]}
                  onPress={close}
                  disabled={locked}
                  accessibilityRole="button"
                >
                  <Text style={[styles.buttonText, { color: colors.cancelText }]}>
                    {failed || stuck ? "Close" : "Cancel"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.button, { backgroundColor: target.color }]}
                  onPress={save}
                  disabled={phase === "saving"}
                  accessibilityRole="button"
                >
                  {phase === "saving" ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text style={[styles.buttonText, { color: "#ffffff" }]}>
                      {failed ? "Try again" : "Confirm"}
                    </Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={[styles.button, { backgroundColor: "#007AFF" }]}
                onPress={onClose}
                accessibilityRole="button"
              >
                <Text style={[styles.buttonText, { color: "#ffffff" }]}>OK</Text>
              </TouchableOpacity>
            )}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
