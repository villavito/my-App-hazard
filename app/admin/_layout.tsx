import React, { useEffect, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import {
  Stack,
  useGlobalSearchParams,
  usePathname,
  useRouter,
} from "expo-router";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { NewReportAlert } from "../../components/NewReportAlert";
import { AGENCIES, AGENCY_COLORS } from "../../constants/agencies";
import { INCIDENT_STATUSES } from "../../constants/incidentStatus";
import { useAuth } from "../../contexts/AuthContext";
import { signOutUser } from "../../services/authService";
import { countIncidentsWithStatus } from "../../services/firestoreService";
import { onIncidentStatusChange } from "../../utils/incidentStatusEvents";
import { reportStatusColor } from "../../utils/reportDisplay";
// Not react-native's: that one left this header white on dark-mode phones.
import { useColorScheme } from "../../utils/useColorScheme";

const INBOX_AGENCIES = AGENCIES;

// The reports list's menu entry. It starts open, so its per-status links
// show without an extra tap.
const REPORTS_MENU = "Incident Reports";

// From this window width the menu stays open beside the page (the header's
// menu button hides and shows it); below it, it slides over the page.
const PIN_WIDTH = 1024;
const PINNED_WIDTH = 240;
// The header's search box needs this much room.
const SEARCH_WIDTH = 900;

// The menu is dark navy in light and dark mode alike.
const NAV = {
  background: "#0f172a",
  active: "#1e293b",
  activeBar: "#3b82f6",
  divider: "rgba(148, 163, 184, 0.16)",
  text: "#cbd5e1",
  activeText: "#ffffff",
  muted: "#94a3b8",
  icon: "#94a3b8",
  activeIcon: "#93c5fd",
  logo: "#2563eb",
  rolePill: "#334580",
  rolePillText: "#e0e7ff",
  danger: "#f87171",
};

type NavChild = {
  label: string;
  route: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  badge?: string;
};

type NavItem = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  route?: string;
  badge?: string;
  children?: NavChild[];
};

// Adds up one status's report count across the agencies an admin can see.
async function countForAgencies(
  agencies: readonly string[],
  status: string,
): Promise<number> {
  const results = await Promise.all(
    agencies.map((agency) => countIncidentsWithStatus(agency, status)),
  );
  return results.reduce(
    (sum, result) => sum + (result.success ? result.data : 0),
    0,
  );
}

const countBadge = (count: number) =>
  count > 0 ? (count > 99 ? "99+" : String(count)) : undefined;

export default function AdminLayout() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const routeParams = useGlobalSearchParams<{ status?: string }>();
  const { user, userRole } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Wide screens: whether the menu is shown beside the page.
  const [pinned, setPinned] = useState(true);
  const [expandedMenus, setExpandedMenus] = useState<string[]>([REPORTS_MENU]);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [inProgressCount, setInProgressCount] = useState(0);
  // Bumped when a new report pops up, so the badge recounts right away.
  const [pendingRefresh, setPendingRefresh] = useState(0);
  const [search, setSearch] = useState("");
  // Measured rather than read from the window: the web page is built ahead
  // of time without a screen size, and the first draw has to match it.
  const [layoutWidth, setLayoutWidth] = useState(0);

  const canPin = layoutWidth >= PIN_WIDTH;
  const showPinned = canPin && pinned;
  const drawerWidth = Math.min(300, (layoutWidth || 360) * 0.82);

  // Mirrors the scoping in admin/incidents.tsx: only super admins count every
  // agency. An admin with no agency assigned counts nothing rather than
  // everything, so the badge can't leak another agency's volume.
  const restrictedAgency = userRole?.agency;
  const visibleAgencies = userRole?.role === "super_admin"
    ? INBOX_AGENCIES
    : restrictedAgency
      ? [restrictedAgency]
      : [];

  useEffect(() => {
    // Querying before Firebase Auth has restored the session fails Firestore's
    // isAdmin() rule check (request.auth is briefly null), so wait for it.
    if (!user) return;

    const checkPending = () => {
      countForAgencies(visibleAgencies, "pending").then(setPendingCount);
    };

    checkPending();
    // In Progress isn't rechecked every minute (each check is a read per
    // agency on the free plan): only now, after a status change or a new
    // report, and when the menu opens.
    countForAgencies(visibleAgencies, "in_progress").then(setInProgressCount);
    // Once a minute: each check costs a read per agency on the free plan.
    const interval = setInterval(checkPending, 60000);
    return () => clearInterval(interval);
  }, [JSON.stringify(visibleAgencies), user, pendingRefresh]);

  // A report marked In Progress or Resolved is no longer pending.
  useEffect(
    () => onIncidentStatusChange(() => setPendingRefresh((n) => n + 1)),
    [],
  );

  // Pending and In Progress are recounted when the menu opens, so the two
  // numbers agree.
  const openSidebar = () => {
    setSidebarOpen(true);
    if (!user) return;
    countForAgencies(visibleAgencies, "in_progress").then(setInProgressCount);
    countForAgencies(visibleAgencies, "pending").then(setPendingCount);
  };

  const toggleMenu = (label: string) => {
    setExpandedMenus((prev) =>
      prev.includes(label) ? prev.filter((m) => m !== label) : [...prev, label],
    );
  };

  const isSuperAdmin = userRole?.role === "super_admin";

  const mainNavItems: NavItem[] = [
    { icon: "grid-outline", label: "Dashboard", route: "/admin/dashboard" },
    ...(isSuperAdmin
      ? [
          {
            icon: "shield-outline" as const,
            label: "Super Admin",
            route: "/admin/super-admin",
          },
        ]
      : []),
    {
      icon: "file-tray-full-outline",
      label: REPORTS_MENU,
      badge: countBadge(pendingCount),
      // One link per status, each opening the list already filtered to it.
      children: [
        {
          label: "All Reports",
          route: "/admin/incidents",
          icon: "albums-outline",
          color: "#60a5fa",
        },
        ...INCIDENT_STATUSES.map((status) => ({
          label: status.label,
          route: `/admin/incidents?status=${status.key}`,
          icon: status.icon,
          color: reportStatusColor(status.key),
          badge:
            status.key === "pending"
              ? countBadge(pendingCount)
              : status.key === "in_progress"
                ? countBadge(inProgressCount)
                : undefined,
        })),
      ],
    },
    {
      icon: "bar-chart-outline",
      label: "Reports & Analytics",
      route: "/admin/reports",
    },
    { icon: "person-outline", label: "Profile", route: "/profile" },
  ];

  // The menu entry for the page on screen. The reports list counts as its
  // status link (or All Reports when it shows every status).
  const isActive = (route?: string) => {
    if (!route) return false;
    const [path, query] = route.split("?");
    if (path !== pathname) return false;
    if (path !== "/admin/incidents") return true;
    const status = new URLSearchParams(query ?? "").get("status");
    return (routeParams.status || null) === status;
  };

  const handleNavigation = (route?: string) => {
    if (route) {
      router.push(route as any);
    }
    setSidebarOpen(false);
  };

  const handleLogout = async () => {
    setProfileDropdownOpen(false);
    await signOutUser();
    router.replace("/login");
  };

  // Opens the reports list showing only the reports that match.
  const runSearch = () => {
    const q = search.trim();
    if (!q) return;
    router.push({ pathname: "/admin/incidents", params: { q } });
    setSearch("");
  };

  const roleLabel = isSuperAdmin
    ? "SUPER ADMIN"
    : restrictedAgency
      ? `${restrictedAgency} ADMIN`
      : "ADMIN";
  const portalLabel = isSuperAdmin
    ? "Super Admin Portal"
    : restrictedAgency
      ? `${restrictedAgency} Admin Portal`
      : "Admin Portal";
  const initial = (userRole?.displayName || user?.email || "A")
    .trim()[0]
    ?.toUpperCase();

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      flexDirection: "row",
      backgroundColor: isDark ? "#0a0a0f" : "#f8fafc",
    },
    main: {
      flex: 1,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: insets.top + 10,
      paddingBottom: 10,
      backgroundColor: isDark ? "#1a1a2e" : "#ffffff",
      borderBottomWidth: 1,
      borderBottomColor: isDark ? "#2a2a4e" : "#eef0f3",
    },
    menuButton: {
      padding: 8,
      borderRadius: 8,
    },
    headerTitles: {
      flex: 1,
      marginLeft: 4,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: "700",
      color: isDark ? "#fff" : "#0f172a",
    },
    headerStatus: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginTop: 2,
    },
    headerStatusText: {
      fontSize: 11,
      color: isDark ? "#94a3b8" : "#64748b",
    },
    liveDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: "#22c55e",
    },
    search: {
      width: layoutWidth >= 1200 ? 340 : 260,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderWidth: 1,
      borderColor: isDark ? "#2a2a4e" : "#dfe2e6",
      borderRadius: 10,
      paddingHorizontal: 12,
      marginRight: 6,
      backgroundColor: isDark ? "#12121f" : "#ffffff",
    },
    searchInput: {
      flex: 1,
      paddingVertical: 8,
      fontSize: 13,
      color: isDark ? "#fff" : "#0f172a",
      ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}),
    },
    bellButton: {
      padding: 8,
      borderRadius: 8,
    },
    bellBadge: {
      position: "absolute",
      top: 2,
      right: 2,
      minWidth: 16,
      height: 16,
      borderRadius: 8,
      paddingHorizontal: 3,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#ef4444",
      borderWidth: 1,
      borderColor: isDark ? "#1a1a2e" : "#ffffff",
    },
    bellBadgeText: {
      color: "#fff",
      fontSize: 9,
      fontWeight: "700",
    },
    profileAvatar: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: "#1e3a8a",
      alignItems: "center",
      justifyContent: "center",
    },
    profileAvatarText: {
      color: "#fff",
      fontSize: 15,
      fontWeight: "700",
    },
    dropdownOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 998,
    },
    dropdown: {
      position: "absolute",
      top: insets.top + 62,
      right: 16,
      backgroundColor: isDark ? "#1a1a2e" : "#ffffff",
      borderRadius: 12,
      padding: 8,
      minWidth: 200,
      boxShadow: "0px 4px 8px rgba(0, 0, 0, 0.2)",
      borderWidth: 1,
      borderColor: isDark ? "#2a2a4e" : "#e0e0e0",
      zIndex: 999,
    },
    dropdownItem: {
      flexDirection: "row",
      alignItems: "center",
      padding: 12,
      borderRadius: 8,
    },
    dropdownItemText: {
      fontSize: 14,
      color: isDark ? "#fff" : "#333",
      marginLeft: 12,
    },
    dropdownDanger: {
      color: "#FF3B30",
    },
    sidebarOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: "rgba(0,0,0,0.5)",
      zIndex: 100,
    },
    drawer: {
      position: "absolute",
      top: 0,
      left: 0,
      bottom: 0,
      width: drawerWidth,
      zIndex: 101,
      boxShadow: "4px 0px 12px rgba(0, 0, 0, 0.3)",
    },
    pinnedSidebar: {
      width: PINNED_WIDTH,
    },
    sidebar: {
      flex: 1,
      backgroundColor: NAV.background,
    },
    sidebarBrand: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 18,
      paddingTop: insets.top + 18,
      paddingBottom: 18,
      borderBottomWidth: 1,
      borderBottomColor: NAV.divider,
    },
    sidebarLogo: {
      width: 36,
      height: 36,
      borderRadius: 9,
      backgroundColor: NAV.logo,
      alignItems: "center",
      justifyContent: "center",
    },
    sidebarBrandText: {
      fontSize: 15,
      fontWeight: "700",
      color: NAV.activeText,
    },
    sidebarBrandSub: {
      fontSize: 11,
      color: NAV.muted,
      marginTop: 1,
    },
    sidebarUser: {
      paddingHorizontal: 18,
      paddingVertical: 16,
      borderBottomWidth: 1,
      borderBottomColor: NAV.divider,
    },
    sidebarUserName: {
      fontSize: 14,
      fontWeight: "600",
      color: NAV.activeText,
    },
    sidebarUserEmail: {
      fontSize: 11,
      color: NAV.muted,
      marginTop: 2,
    },
    rolePill: {
      alignSelf: "flex-start",
      backgroundColor: NAV.rolePill,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 6,
      marginTop: 8,
    },
    rolePillText: {
      color: NAV.rolePillText,
      fontSize: 10,
      fontWeight: "700",
    },
    agencyIndicator: {
      flexDirection: "row",
      marginTop: 8,
      gap: 4,
    },
    agencyDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    sidebarNav: {
      flex: 1,
    },
    sidebarNavContent: {
      paddingVertical: 12,
      gap: 2,
    },
    navItem: {
      flexDirection: "row",
      alignItems: "center",
      marginHorizontal: 10,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 8,
    },
    navItemActive: {
      backgroundColor: NAV.active,
    },
    activeBar: {
      position: "absolute",
      left: 0,
      top: 8,
      bottom: 8,
      width: 3,
      borderRadius: 2,
      backgroundColor: NAV.activeBar,
    },
    navIcon: {
      width: 22,
      marginRight: 12,
    },
    navLabel: {
      flex: 1,
      fontSize: 14,
      color: NAV.text,
      fontWeight: "500",
    },
    navLabelActive: {
      color: NAV.activeText,
      fontWeight: "700",
    },
    navBadge: {
      backgroundColor: "#ef4444",
      paddingHorizontal: 7,
      paddingVertical: 1,
      borderRadius: 10,
      minWidth: 20,
      alignItems: "center",
    },
    navBadgeText: {
      color: "#fff",
      fontSize: 11,
      fontWeight: "700",
    },
    navArrow: {
      marginLeft: 8,
    },
    childItem: {
      flexDirection: "row",
      alignItems: "center",
      marginHorizontal: 10,
      paddingLeft: 46,
      paddingRight: 12,
      paddingVertical: 8,
      borderRadius: 8,
    },
    childIcon: {
      marginRight: 10,
    },
    childLabel: {
      flex: 1,
      fontSize: 13,
      color: NAV.text,
    },
    sidebarFooter: {
      paddingHorizontal: 10,
      paddingTop: 10,
      paddingBottom: insets.bottom + 14,
      borderTopWidth: 1,
      borderTopColor: NAV.divider,
    },
    sidebarFooterItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 8,
    },
    sidebarFooterText: {
      fontSize: 14,
      color: NAV.muted,
    },
  });

  const renderNavItem = (item: NavItem) => {
    const hasChildren = item.children && item.children.length > 0;
    const isExpanded = expandedMenus.includes(item.label);
    const active = isActive(item.route);

    return (
      <View key={item.label}>
        <TouchableOpacity
          style={[styles.navItem, active && styles.navItemActive]}
          onPress={() => {
            if (hasChildren) {
              toggleMenu(item.label);
            } else {
              handleNavigation(item.route);
            }
          }}
          accessibilityRole="button"
          accessibilityState={{ selected: active, expanded: hasChildren ? isExpanded : undefined }}
        >
          {active ? <View style={styles.activeBar} /> : null}
          <Ionicons
            name={item.icon}
            size={19}
            color={active ? NAV.activeIcon : NAV.icon}
            style={styles.navIcon}
          />
          <Text style={[styles.navLabel, active && styles.navLabelActive]}>
            {item.label}
          </Text>
          {/* Once open, the badge moves to the matching link below. */}
          {item.badge && !(hasChildren && isExpanded) ? (
            <View style={styles.navBadge}>
              <Text style={styles.navBadgeText}>{item.badge}</Text>
            </View>
          ) : null}
          {hasChildren && (
            <Ionicons
              name={isExpanded ? "chevron-up" : "chevron-down"}
              size={16}
              color={NAV.muted}
              style={styles.navArrow}
            />
          )}
        </TouchableOpacity>
        {hasChildren && isExpanded && (
          <View>
            {item.children!.map((child) => {
              const childActive = isActive(child.route);
              return (
                <TouchableOpacity
                  key={child.route}
                  style={[styles.childItem, childActive && styles.navItemActive]}
                  onPress={() => handleNavigation(child.route)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: childActive }}
                >
                  <Ionicons
                    name={child.icon}
                    size={16}
                    color={child.color}
                    style={styles.childIcon}
                  />
                  <Text
                    style={[styles.childLabel, childActive && styles.navLabelActive]}
                  >
                    {child.label}
                  </Text>
                  {child.badge ? (
                    <View
                      style={[styles.navBadge, { backgroundColor: child.color }]}
                    >
                      <Text style={styles.navBadgeText}>{child.badge}</Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    );
  };

  // The menu itself, pinned beside the page or sliding over it (`drawer`).
  const renderSidebar = (drawer: boolean) => (
    <View style={styles.sidebar}>
      <View style={styles.sidebarBrand}>
        <View style={styles.sidebarLogo}>
          <Ionicons name="shield" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.sidebarBrandText} numberOfLines={1}>
            Incident Command
          </Text>
          <Text style={styles.sidebarBrandSub} numberOfLines={1}>
            {portalLabel}
          </Text>
        </View>
      </View>

      <View style={styles.sidebarUser}>
        <Text style={styles.sidebarUserName} numberOfLines={1}>
          {userRole?.displayName || "Admin User"}
        </Text>
        <Text style={styles.sidebarUserEmail} numberOfLines={1}>
          {user?.email || ""}
        </Text>
        <View style={styles.rolePill}>
          <Text style={styles.rolePillText}>{roleLabel}</Text>
        </View>
        {/* Only the admin's own agency, unless unrestricted. */}
        <View style={styles.agencyIndicator}>
          {visibleAgencies.map((agency) => (
            <View
              key={agency}
              style={[styles.agencyDot, { backgroundColor: AGENCY_COLORS[agency] }]}
            />
          ))}
        </View>
      </View>

      {/* On short screens the list scrolls; the bar shows there's more. */}
      <ScrollView
        style={styles.sidebarNav}
        contentContainerStyle={styles.sidebarNavContent}
        showsVerticalScrollIndicator
      >
        {mainNavItems.map(renderNavItem)}
      </ScrollView>

      <View style={styles.sidebarFooter}>
        <TouchableOpacity
          style={styles.sidebarFooterItem}
          onPress={handleLogout}
          accessibilityRole="button"
        >
          <Ionicons name="log-out-outline" size={20} color={NAV.danger} />
          <Text style={[styles.sidebarFooterText, { color: NAV.danger }]}>
            Log Out
          </Text>
        </TouchableOpacity>
        {drawer ? (
          <TouchableOpacity
            style={styles.sidebarFooterItem}
            onPress={() => setSidebarOpen(false)}
            accessibilityRole="button"
          >
            <Ionicons name="close-outline" size={20} color={NAV.muted} />
            <Text style={styles.sidebarFooterText}>Close Menu</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );

  return (
    <View
      style={styles.container}
      onLayout={(event) => setLayoutWidth(event.nativeEvent.layout.width)}
    >
      {showPinned ? (
        <View style={styles.pinnedSidebar}>{renderSidebar(false)}</View>
      ) : null}

      <View style={styles.main}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.menuButton}
            onPress={canPin ? () => setPinned((current) => !current) : openSidebar}
            accessibilityRole="button"
            accessibilityLabel={
              canPin ? (pinned ? "Hide menu" : "Show menu") : "Open menu"
            }
          >
            <Ionicons
              name="menu-outline"
              size={24}
              color={isDark ? "#fff" : "#333"}
            />
          </TouchableOpacity>
          <View style={styles.headerTitles}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Admin Dashboard
            </Text>
            <View style={styles.headerStatus}>
              <Text style={styles.headerStatusText}>Real-time status</Text>
              <View style={styles.liveDot} />
              <Text style={styles.headerStatusText}>Incident alerts on</Text>
            </View>
          </View>
          {layoutWidth >= SEARCH_WIDTH ? (
            <View style={styles.search}>
              <Ionicons name="search-outline" size={16} color="#94a3b8" />
              <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                onSubmitEditing={runSearch}
                returnKeyType="search"
                placeholder="Search incidents, locations, reports..."
                placeholderTextColor="#94a3b8"
                accessibilityLabel="Search incident reports"
              />
            </View>
          ) : null}
          <TouchableOpacity
            style={styles.bellButton}
            onPress={() => router.push("/admin/incidents")}
            accessibilityRole="button"
            accessibilityLabel={`${pendingCount} pending reports`}
          >
            <Ionicons
              name="notifications-outline"
              size={22}
              color={isDark ? "#fff" : "#333"}
            />
            {pendingCount > 0 && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>
                  {pendingCount > 99 ? "99+" : pendingCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setProfileDropdownOpen(!profileDropdownOpen)}
            accessibilityRole="button"
            accessibilityLabel="Account menu"
          >
            <View style={styles.profileAvatar}>
              <Text style={styles.profileAvatarText}>{initial || "A"}</Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Page Content */}
        <Stack
          screenOptions={{
            headerShown: false,
            animation: "slide_from_right",
          }}
        />
      </View>

      {/* Profile Dropdown */}
      {profileDropdownOpen && (
        <>
          <Pressable
            style={styles.dropdownOverlay}
            onPress={() => setProfileDropdownOpen(false)}
          />
          <View style={styles.dropdown}>
            <TouchableOpacity
              style={styles.dropdownItem}
              onPress={() => {
                setProfileDropdownOpen(false);
                router.push("/profile");
              }}
            >
              <Ionicons name="person-outline" size={18} color="#007AFF" />
              <Text style={styles.dropdownItemText}>My Profile</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.dropdownItem}
              onPress={handleLogout}
            >
              <Ionicons name="log-out-outline" size={18} color="#FF3B30" />
              <Text style={[styles.dropdownItemText, styles.dropdownDanger]}>
                Sign Out
              </Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* Sliding menu (narrow screens) */}
      {!showPinned && sidebarOpen && (
        <>
          <Pressable
            style={styles.sidebarOverlay}
            onPress={() => setSidebarOpen(false)}
          />
          <View style={styles.drawer}>{renderSidebar(true)}</View>
        </>
      )}

      {/* Pops up over any admin page when a new report arrives. */}
      <NewReportAlert
        agencies={!user ? [] : isSuperAdmin ? null : visibleAgencies}
        onNewReport={() => setPendingRefresh((n) => n + 1)}
      />
    </View>
  );
}
