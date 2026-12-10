import { Ionicons } from "@expo/vector-icons";
import { router, Tabs } from "expo-router";
import { type ComponentProps, useCallback, useEffect, useState } from "react";
import {
  type ColorValue,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../contexts/AuthContext";
import { getUnreadCounts } from "../../services/firestoreService";
import { onRefreshUnreadBadges } from "../../utils/unreadBadges";
import { useColorScheme } from "../../utils/useColorScheme";

type IconName = ComponentProps<typeof Ionicons>["name"];

type TabIconProps = {
  name: IconName;
  color: ColorValue;
  size: number;
  inactiveColor: string;
  borderColor: string;
  // A red dot, or a red count bubble when it is a number above 0.
  badge?: "dot" | number;
};

function TabIcon({
  name,
  color,
  size,
  inactiveColor,
  borderColor,
  badge,
}: TabIconProps) {
  return (
    <View>
      <Ionicons
        name={name}
        size={size}
        color={typeof color === "string" ? color : inactiveColor}
      />
      {badge === "dot" && (
        <View
          style={{
            position: "absolute",
            top: -2,
            right: -4,
            width: 9,
            height: 9,
            borderRadius: 5,
            backgroundColor: "#FF3B30",
            borderWidth: 1,
            borderColor,
          }}
        />
      )}
      {typeof badge === "number" && badge > 0 && (
        <View
          style={{
            position: "absolute",
            top: -4,
            right: -10,
            minWidth: 18,
            height: 18,
            paddingHorizontal: 4,
            borderRadius: 9,
            backgroundColor: "#FF3B30",
            borderWidth: 1.5,
            borderColor,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: "#fff", fontSize: 10, fontWeight: "700" }}>
            {badge > 99 ? "99+" : badge}
          </Text>
        </View>
      )}
    </View>
  );
}

// The raised round "+" in the middle of the bar: opens Report Incident.
function ReportButton({ borderColor }: { borderColor: string }) {
  return (
    <View style={reportButtonStyles.slot}>
      <Pressable
        onPress={() => router.push("/capture-incident")}
        accessibilityRole="button"
        accessibilityLabel="Report an incident"
        style={({ pressed }) => [
          reportButtonStyles.circle,
          { borderColor },
          pressed && { opacity: 0.85, transform: [{ scale: 0.95 }] },
        ]}
      >
        <Ionicons name="add" size={34} color="#fff" />
      </Pressable>
    </View>
  );
}

const reportButtonStyles = StyleSheet.create({
  slot: {
    flex: 1,
    alignItems: "center",
  },
  circle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    // Sits half above the bar.
    marginTop: -22,
    backgroundColor: "#007AFF",
    borderWidth: 4,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0px 3px 8px rgba(0, 122, 255, 0.35)",
  },
});

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [hasUnread, setHasUnread] = useState(false);

  const checkUnread = useCallback(() => {
    if (!user) return;
    getUnreadCounts(user.uid).then((result) => {
      if (result.success) {
        setUnreadMessages(result.data.messages);
        setHasUnread(result.data.notifications > 0);
      }
    });
  }, [user]);

  useEffect(() => {
    if (!user) return;

    checkUnread();
    // Once a minute: each check costs two reads on the free plan.
    const interval = setInterval(checkUnread, 60000);
    const unsubscribe = onRefreshUnreadBadges(checkUnread);
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [user, checkUnread]);

  const inactiveColor = isDark ? "#666" : "#999";
  const tabBarBackground = isDark ? "#1a1a1a" : "#fff";

  const renderIcon = (name: IconName, badge?: "dot" | number) =>
    function TabBarIcon({ color, size }: { color: ColorValue; size: number }) {
      return (
        <TabIcon
          name={name}
          color={color}
          size={size}
          badge={badge}
          inactiveColor={inactiveColor}
          borderColor={tabBarBackground}
        />
      );
    };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#007AFF",
        tabBarInactiveTintColor: inactiveColor,
        tabBarStyle: {
          backgroundColor: tabBarBackground,
          borderTopColor: isDark ? "#2a2a2a" : "#e0e0e0",
          borderTopWidth: 1,
          // 60 leaves room for each icon and its label (extra top/bottom
          // padding here used to cut the labels off). insets.bottom is the
          // phone's own button bar / home line, which the bar now pads for
          // itself - a fixed 40px gap used to stand in for it, leaving an
          // empty strip under the bar in browsers. It is 0 in a browser.
          height: 60 + insets.bottom,
          paddingBottom: insets.bottom,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
        },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{ title: "Home", tabBarIcon: renderIcon("home-outline") }}
      />
      {/* The user's own submitted reports ("My Incident History Report"). */}
      <Tabs.Screen
        name="my-reports"
        options={{
          // Short labels: six tabs and the "+" share a phone's width.
          title: "Reports",
          tabBarIcon: renderIcon("document-text-outline"),
        }}
      />
      {/* Messages agencies wrote about the user's reports. */}
      <Tabs.Screen
        name="inbox"
        options={{
          title: "Inbox",
          tabBarIcon: renderIcon("mail-outline", user ? unreadMessages : 0),
        }}
      />
      {/* Not a page: a round "+" that opens Report Incident. */}
      <Tabs.Screen
        name="new-report"
        options={{
          title: "Report",
          tabBarButton: () => <ReportButton borderColor={tabBarBackground} />,
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Alerts",
          tabBarIcon: renderIcon(
            "notifications-outline",
            user && hasUnread ? "dot" : undefined,
          ),
        }}
      />
      {/* Not "profile": app/profile.tsx already owns /profile, so refreshing
          the browser on this tab opened that page instead, without the tabs. */}
      <Tabs.Screen
        name="account"
        options={{ title: "Profile", tabBarIcon: renderIcon("person-outline") }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Settings",
          tabBarIcon: renderIcon("settings-outline"),
          // Its pages (Edit Profile, Help Center...) open inside the tab.
          // Leaving the tab closes them, so coming back shows the list.
          popToTopOnBlur: true,
        }}
      />
    </Tabs>
  );
}
