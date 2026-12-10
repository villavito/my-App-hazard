import { Stack } from "expo-router";

// The Settings tab's own pages (Edit Profile, Change Password, Help Center
// and the rest) open inside the tab, so the bottom bar stays on screen.
// They used to open over the whole app, which hid the bar.
export const unstable_settings = {
  // A page opened straight from its address (a browser refresh) keeps the
  // Settings list underneath, so going back lands there.
  anchor: "index",
};

export default function SettingsLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: "transparent" },
        animation: "fade",
        gestureEnabled: true,
      }}
    />
  );
}
