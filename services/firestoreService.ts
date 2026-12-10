import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  type DocumentData,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { db, getAuthInstance } from "../config/firebase";
import { AGENCIES, type Agency } from "../constants/agencies";
import { emitIncidentStatusChange } from "../utils/incidentStatusEvents";
import type { ReportSummary } from "../utils/reportDisplay";
import { deleteIncidentVideo } from "../utils/videoStore";

// User Services
export const createUserDocument = async (userData: any) => {
  try {
    const userRef = doc(db, "users", userData.uid);
    await setDoc(userRef, {
      ...userData,
      createdAt: serverTimestamp(),
      lastLogin: serverTimestamp(),
    });
    return { success: true };
  } catch (error) {
    console.error("Error creating user document:", error);
    return { success: false, error };
  }
};

export const getUserDocument = async (uid: string) => {
  try {
    const userRef = doc(db, "users", uid);
    const userDoc = await getDoc(userRef);
    if (userDoc.exists()) {
      return { success: true, data: userDoc.data() };
    }
    return { success: false, error: "User not found" };
  } catch (error) {
    console.error("Error getting user document:", error);
    return { success: false, error };
  }
};

export const updateUserLastLogin = async (uid: string) => {
  try {
    const userRef = doc(db, "users", uid);
    await updateDoc(userRef, {
      lastLogin: serverTimestamp(),
    });
    return { success: true };
  } catch (error) {
    console.error("Error updating last login:", error);
    return { success: false, error };
  }
};

// Incident Services
export const createIncidentReport = async (incidentData: any) => {
  try {
    const incidentId = `${incidentData.userId}_${Date.now()}`;
    const incidentRef = doc(db, "incidents", incidentId);

    const completeIncidentData = {
      ...incidentData,
      id: incidentId,
      status: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(incidentRef, completeIncidentData);
    return { success: true, data: completeIncidentData };
  } catch (error) {
    console.error("Error creating incident report:", error);
    return { success: false, error };
  }
};

export const getUserIncidents = async (userId: string) => {
  try {
    const hazardsQuery = query(
      collection(db, "incidents"),
      where("userId", "==", userId),
    );
    const querySnapshot = await getDocs(hazardsQuery);

    const hazards = querySnapshot.docs
      .map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }))
      .sort((a: any, b: any) => {
        const aTime = a.createdAt?.toDate?.()?.getTime() ?? 0;
        const bTime = b.createdAt?.toDate?.()?.getTime() ?? 0;
        return bTime - aTime;
      });

    return { success: true, data: hazards };
  } catch (error) {
    console.error("Error getting user incidents:", error);
    return { success: false, error };
  }
};

// The user's newest report, how many they have sent and how many of those are
// resolved, for the Home screen card. Three reads (one document and two
// counts) however many reports there are - fetching them all would cost a
// read per report on every visit to Home. Uses the userId + createdAt index in
// firestore.indexes.json.
export const getLatestUserIncident = async (userId: string) => {
  // Same sign-out timing guard as getUnreadCounts below.
  if (getAuthInstance().currentUser?.uid !== userId) {
    return { success: false as const, error: "Not signed in as this user" };
  }
  try {
    const own = where("userId", "==", userId);
    const [latestSnapshot, countSnapshot, resolvedSnapshot] = await Promise.all([
      getDocs(
        query(
          collection(db, "incidents"),
          own,
          orderBy("createdAt", "desc"),
          limit(1),
        ),
      ),
      getCountFromServer(query(collection(db, "incidents"), own)),
      getCountFromServer(
        query(
          collection(db, "incidents"),
          own,
          where("status", "==", "resolved"),
        ),
      ),
    ]);
    const newest = latestSnapshot.docs[0];
    const total = countSnapshot.data().count;
    return {
      success: true as const,
      data: {
        latest: newest
          ? ({ id: newest.id, ...newest.data() } as ReportSummary)
          : null,
        total,
        // Counted separately, so a report resolved in between can't push it
        // past the total.
        resolved: Math.min(resolvedSnapshot.data().count, total),
      },
    };
  } catch (error) {
    if ((error as { code?: string })?.code !== "permission-denied") {
      console.error("Error getting the latest incident:", error);
    }
    return { success: false as const, error };
  }
};

// `agency` scopes the read to a single agency's incidents. It isn't optional
// filtering for convenience: under the Firestore rules an agency admin may only
// read its own agency's documents, and an unfiltered query is rejected outright
// rather than trimmed, so callers must pass their agency or be a super admin.
export const getAllIncidents = async (limitCount = 50, agency?: string) => {
  if (agency) {
    return getIncidentsByAgency(agency, limitCount);
  }

  try {
    const hazardsQuery = query(
      collection(db, "incidents"),
      orderBy("createdAt", "desc"),
      limit(limitCount),
    );
    const querySnapshot = await getDocs(hazardsQuery);

    const hazards = querySnapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    return { success: true, data: hazards };
  } catch (error) {
    console.error("Error getting all incidents:", error);
    return { success: false, error };
  }
};

export const getIncidentById = async (incidentId: string) => {
  try {
    const incidentRef = doc(db, "incidents", incidentId);
    const incidentDoc = await getDoc(incidentRef);
    if (incidentDoc.exists()) {
      return {
        success: true,
        data: { id: incidentDoc.id, ...incidentDoc.data() },
      };
    }
    return { success: false, error: "Incident not found" };
  } catch (error) {
    console.error("Error getting incident by id:", error);
    return { success: false, error };
  }
};

// Agencies collection: tracks which agencies currently have at least one
// registered admin, so the report-incident screen can offer a submit button
// only for agencies someone is actually watching.
export const getActiveAgencies = async (): Promise<Agency[]> => {
  try {
    const agenciesQuery = query(
      collection(db, "agencies"),
      where("active", "==", true),
    );
    const querySnapshot = await getDocs(agenciesQuery);
    return querySnapshot.docs
      .map((docSnap) => docSnap.id as Agency)
      .filter((id) => (AGENCIES as readonly string[]).includes(id));
  } catch (error) {
    console.error("Error getting active agencies:", error);
    return [];
  }
};

// Live version of getActiveAgencies: calls `onChange` now and again whenever an
// agency gains or loses its admin, so the report screen updates without the
// citizen having to leave and reopen it. Returns the unsubscribe function.
export const subscribeToActiveAgencies = (
  onChange: (agencies: Agency[]) => void,
) =>
  onSnapshot(
    query(collection(db, "agencies"), where("active", "==", true)),
    (querySnapshot) => {
      onChange(
        querySnapshot.docs
          .map((docSnap) => docSnap.id as Agency)
          .filter((id) => (AGENCIES as readonly string[]).includes(id)),
      );
    },
    (error) => {
      console.error("Error listening to active agencies:", error);
    },
  );

export type NewIncidentAlert = {
  id: string;
  category?: string;
  description?: string;
  incidentLevel?: string | null;
  injuryLevel?: string;
  location?: string;
  involvedAgency?: string;
  userEmail?: string;
  createdAt?: Timestamp;
};

// Calls `onNew` for each report sent after this starts listening - for the
// given agencies, or every agency when `agencies` is null (super admins). Only
// the newest few reports are watched, so it costs a handful of reads when it
// starts and one per new report after that. Returns the unsubscribe function.
export const subscribeToNewIncidents = (
  agencies: readonly string[] | null,
  onNew: (incident: NewIncidentAlert) => void,
) => {
  const newest = (...filters: ReturnType<typeof where>[]) =>
    query(
      collection(db, "incidents"),
      ...filters,
      orderBy("createdAt", "desc"),
      limit(5),
    );
  const queries =
    agencies === null
      ? [newest()]
      : agencies.map((agency) => newest(where("involvedAgency", "==", agency)));

  const unsubscribes = queries.map((incidentsQuery) => {
    // Newest createdAt already known. Taken from the server's first answer -
    // a cached answer may lack reports that existed before this started,
    // which would otherwise pop up as if they were new.
    let newestSeen: number | null = null;
    return onSnapshot(
      incidentsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        const times = snapshot.docs.map(
          (docSnap) => (docSnap.data().createdAt as Timestamp | null)?.toMillis() ?? 0,
        );
        if (newestSeen === null) {
          if (!snapshot.metadata.fromCache) newestSeen = Math.max(0, ...times);
          return;
        }
        for (const change of snapshot.docChanges()) {
          if (change.type !== "added") continue;
          const data = change.doc.data();
          const createdMs = (data.createdAt as Timestamp | null)?.toMillis() ?? 0;
          // Older reports also slide into the window when a newer one is
          // deleted - only genuinely newer ones are announced.
          if (createdMs > newestSeen) {
            onNew({ ...(data as Omit<NewIncidentAlert, "id">), id: change.doc.id });
          }
        }
        newestSeen = Math.max(newestSeen, ...times);
      },
      (error) => {
        console.error("Error listening for new incident reports:", error);
      },
    );
  });
  return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
};

// A live copy of every report for the given agencies, with one listener per
// agency - the same scoping the Firestore rules require. `onChange` gets the
// whole list once every agency has answered, then again after each report is
// added, changed or deleted, along with how many agencies couldn't be read.
// It costs one read per report when it starts and one per change after that,
// far less than reloading. Returns the unsubscribe function.
export const subscribeToAgencyIncidents = (
  agencies: readonly string[],
  onChange: (incidents: DocumentData[], failedAgencies: number) => void,
) => {
  if (agencies.length === 0) {
    // Nothing to watch (an admin with no agency yet): answer right away.
    const timer = setTimeout(() => onChange([], 0), 0);
    return () => clearTimeout(timer);
  }

  const byAgency = new Map<string, DocumentData[]>();
  const failed = new Set<string>();
  const emit = () => {
    // Wait for every agency's first answer, so the map doesn't start out
    // fitted to just one of them.
    if (byAgency.size + failed.size < agencies.length) return;
    onChange([...byAgency.values()].flat(), failed.size);
  };

  const unsubscribes = agencies.map((agency) =>
    onSnapshot(
      query(collection(db, "incidents"), where("involvedAgency", "==", agency)),
      (snapshot) => {
        failed.delete(agency);
        byAgency.set(
          agency,
          snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })),
        );
        emit();
      },
      (error) => {
        console.error(`Error listening to ${agency} incident reports:`, error);
        byAgency.delete(agency);
        failed.add(agency);
        emit();
      },
    ),
  );
  return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
};

export type ReporterProfile = {
  name: string | null;
  email: string | null;
  phoneNumber: string | null;
};

const reporterProfiles = new Map<string, Promise<ReporterProfile | null>>();

// The name and contact details of the person who sent a report, from their
// user profile (the rules let admins read any profile). Remembered for the
// session, so it costs one read per reporter.
export const getReporterProfile = (uid: string): Promise<ReporterProfile | null> => {
  let pending = reporterProfiles.get(uid);
  if (!pending) {
    const text = (value: unknown) =>
      typeof value === "string" && value.trim() ? value.trim() : null;
    pending = getDoc(doc(db, "users", uid))
      .then((snapshot) => {
        if (!snapshot.exists()) return null;
        const data = snapshot.data();
        return {
          name: text(data.displayName),
          email: text(data.email),
          phoneNumber: text(data.phoneNumber),
        };
      })
      .catch((error) => {
        console.warn("Could not load the reporter's profile:", error);
        // Let a later look try again.
        reporterProfiles.delete(uid);
        return null;
      });
    reporterProfiles.set(uid, pending);
  }
  return pending;
};

export const setAgencyActive = async (agency: Agency) => {
  // The `agency: Agency` type only holds at compile time - this value
  // actually comes from a Firestore user doc (an untyped cast), so a bad
  // value (wrong casing, a typo from a manual console edit, ...) can reach
  // here at runtime despite the type. Firestore's rules would reject that
  // write as a generic, confusing "permission denied" anyway, so catch it
  // here with a message that actually says what's wrong.
  if (!(AGENCIES as readonly string[]).includes(agency)) {
    console.warn(
      `setAgencyActive: "${agency}" is not a valid agency (expected one of ${AGENCIES.join(", ")}). Skipping - check this account's users/{uid}.agency field for a typo or casing mismatch.`,
    );
    return;
  }

  try {
    await setDoc(
      doc(db, "agencies", agency),
      { active: true, updatedAt: serverTimestamp() },
      { merge: true },
    );
  } catch (error) {
    console.error("Error marking agency active:", error);
  }
};

// Counterpart to setAgencyActive, for when an agency's last admin is demoted:
// hides it from the report-incident screen so citizens can't send reports to
// an inbox nobody is watching.
export const setAgencyInactive = async (agency: Agency) => {
  try {
    await setDoc(
      doc(db, "agencies", agency),
      { active: false, updatedAt: serverTimestamp() },
      { merge: true },
    );
  } catch (error) {
    console.error("Error marking agency inactive:", error);
  }
};

// How many of an agency's reports have a status, e.g. "pending". Counted
// server-side (one read per 1,000 matches), so the admin badges - the pending
// one is polled while the dashboard is open - neither download reports nor
// stop counting at the newest 50.
export const countIncidentsWithStatus = async (
  agency: string,
  status: string,
) => {
  try {
    const snapshot = await getCountFromServer(
      query(
        collection(db, "incidents"),
        where("involvedAgency", "==", agency),
        where("status", "==", status),
      ),
    );
    return { success: true as const, data: snapshot.data().count };
  } catch (error) {
    console.error(`Error counting ${status} incidents:`, error);
    return { success: false as const, error };
  }
};

export const getIncidentsByAgency = async (agency: string, limitCount = 50) => {
  try {
    const incidentsQuery = query(
      collection(db, "incidents"),
      where("involvedAgency", "==", agency),
    );
    const querySnapshot = await getDocs(incidentsQuery);

    const incidents = querySnapshot.docs
      .map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      }))
      .sort((a: any, b: any) => {
        const aTime = a.createdAt?.toDate?.()?.getTime() ?? 0;
        const bTime = b.createdAt?.toDate?.()?.getTime() ?? 0;
        return bTime - aTime;
      })
      .slice(0, limitCount);

    return { success: true, data: incidents };
  } catch (error) {
    console.error("Error getting incidents by agency:", error);
    return { success: false, error };
  }
};

// Every incident created in [start, end), uncapped, for report generation.
// Same agency scoping rule as getAllIncidents. Ordered newest first so the
// agency variant uses the existing (involvedAgency, createdAt desc) index.
const incidentsInRangeQuery = (start: Date, end: Date, agency?: string) =>
  query(
    collection(db, "incidents"),
    ...(agency ? [where("involvedAgency", "==", agency)] : []),
    where("createdAt", ">=", Timestamp.fromDate(start)),
    where("createdAt", "<", Timestamp.fromDate(end)),
    orderBy("createdAt", "desc"),
  );

export const getIncidentsInRange = async (
  start: Date,
  end: Date,
  agency?: string,
) => {
  try {
    const querySnapshot = await getDocs(
      incidentsInRangeQuery(start, end, agency),
    );

    const incidents = querySnapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    }));

    return { success: true, data: incidents };
  } catch (error) {
    console.error("Error getting incidents in range:", error);
    return { success: false, error };
  }
};

// Just the number of incidents in [start, end) - counted server-side, so the
// report's "vs previous period" figure doesn't download a second period.
export const countIncidentsInRange = async (
  start: Date,
  end: Date,
  agency?: string,
) => {
  try {
    const snapshot = await getCountFromServer(
      incidentsInRangeQuery(start, end, agency),
    );
    return { success: true, data: snapshot.data().count };
  } catch (error) {
    console.error("Error counting incidents in range:", error);
    return { success: false, error };
  }
};

export const getAgencyIncidentCounts = async (agency?: string) => {
  try {
    const allIncidentsResult = await getAllIncidents(1000, agency);
    if (!allIncidentsResult.success) {
      return { success: false, error: allIncidentsResult.error };
    }

    const incidents = allIncidentsResult.data ?? [];
    const counts: Record<string, number> = Object.fromEntries(
      AGENCIES.map((agency) => [agency, 0]),
    );

    incidents.forEach((incident: any) => {
      if (
        incident.involvedAgency &&
        counts[incident.involvedAgency] !== undefined
      ) {
        counts[incident.involvedAgency] += 1;
      }
    });

    return { success: true, data: counts };
  } catch (error) {
    console.error("Error getting agency incident counts:", error);
    return { success: false, error };
  }
};

export const updateIncidentStatus = async (
  incidentId: string,
  status: string,
) => {
  try {
    const incidentRef = doc(db, "incidents", incidentId);
    const incidentSnap = await getDoc(incidentRef);

    await updateDoc(incidentRef, {
      status,
      updatedAt: serverTimestamp(),
    });
    // Let the admin list, dashboard and reports show the new status now.
    emitIncidentStatusChange(incidentId, status);

    // The status is already saved at this point, so a failed notification
    // mustn't make the admin think the update itself failed.
    let notified = true;
    if (incidentSnap.exists()) {
      const incident = incidentSnap.data() as any;
      if (incident.userId) {
        const agency = incident.involvedAgency;
        try {
          await addDoc(collection(db, "notifications"), {
            userId: incident.userId,
            incidentId,
            agency: agency ?? null,
            status,
            title: agency ? `${agency} Report Update` : "Report Update",
            message: `Your ${agency ? `${agency} ` : ""}incident report is now ${status.replace("_", " ")}.`,
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch (error) {
          console.warn("Status updated, but notifying the reporter failed:", error);
          notified = false;
        }
      }
    }

    return { success: true, notified };
  } catch (error) {
    console.error("Error updating incident status:", error);
    return { success: false, error };
  }
};

export const addIncidentComment = async (
  incidentId: string,
  comment: string,
) => {
  try {
    const incidentRef = doc(db, "incidents", incidentId);
    const incidentSnap = await getDoc(incidentRef);

    if (!incidentSnap.exists()) {
      return { success: false, error: "Incident not found" };
    }

    const incident = incidentSnap.data() as any;
    if (!incident.userId) {
      return { success: false, error: "Incident has no reporting user" };
    }

    const agency = incident.involvedAgency;
    await addDoc(collection(db, "notifications"), {
      userId: incident.userId,
      incidentId,
      agency: agency ?? null,
      // Marks it for the Inbox tab, apart from status-update notifications.
      type: "message",
      incidentCategory: incident.category ?? null,
      title: agency
        ? `New message from ${agency}`
        : "New message about your report",
      message: comment,
      read: false,
      createdAt: serverTimestamp(),
    });

    return { success: true };
  } catch (error) {
    console.error("Error adding incident comment:", error);
    return { success: false, error };
  }
};

// The status updates and agency messages about one of the user's reports,
// oldest first, for its timeline. One read per update.
export const getReportUpdates = async (userId: string, incidentId: string) => {
  try {
    const snapshot = await getDocs(
      query(
        collection(db, "notifications"),
        where("userId", "==", userId),
        where("incidentId", "==", incidentId),
      ),
    );
    const updates = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }) as any)
      .sort((a: any, b: any) => {
        const aTime = a.createdAt?.toDate?.()?.getTime() ?? 0;
        const bTime = b.createdAt?.toDate?.()?.getTime() ?? 0;
        return aTime - bTime;
      });
    return { success: true as const, data: updates };
  } catch (error) {
    console.error("Error getting report updates:", error);
    return { success: false as const, error };
  }
};

// Notification Services
export const getNotificationById = async (notificationId: string) => {
  try {
    const notificationDoc = await getDoc(
      doc(db, "notifications", notificationId),
    );
    if (notificationDoc.exists()) {
      return {
        success: true,
        data: { id: notificationDoc.id, ...notificationDoc.data() },
      };
    }
    return { success: false, error: "Notification not found" };
  } catch (error) {
    console.error("Error getting notification by id:", error);
    return { success: false, error };
  }
};

// A message an agency wrote to the reporter (shown in the Inbox tab), as
// opposed to an automatic status update (shown under Notifications). Messages
// sent before the `type` field existed have no status and a "New message"
// title.
export const isAgencyMessage = (notification: any) =>
  notification?.type === "message" ||
  (!notification?.status &&
    typeof notification?.title === "string" &&
    notification.title.startsWith("New message"));

// How many unread messages and unread other notifications the user has.
// Counted server-side, so the tab badges (polled while the app is open) cost
// two reads instead of downloading every notification.
export const getUnreadCounts = async (userId: string) => {
  // While signing out (or switching accounts) Firebase drops the sign-in a
  // moment before the app notices, and Firestore then refuses the count.
  // Skip the check instead of logging a scary permission error.
  if (getAuthInstance().currentUser?.uid !== userId) {
    return { success: false as const, error: "Not signed in as this user" };
  }
  try {
    const [all, messages] = await Promise.all([
      getCountFromServer(
        query(
          collection(db, "notifications"),
          where("userId", "==", userId),
          where("read", "==", false),
        ),
      ),
      getCountFromServer(
        query(
          collection(db, "notifications"),
          where("userId", "==", userId),
          where("read", "==", false),
          where("type", "==", "message"),
        ),
      ),
    ]);
    const unreadMessages = messages.data().count;
    return {
      success: true as const,
      data: {
        messages: unreadMessages,
        notifications: Math.max(0, all.data().count - unreadMessages),
      },
    };
  } catch (error) {
    if ((error as { code?: string })?.code !== "permission-denied") {
      console.error("Error counting unread notifications:", error);
    }
    return { success: false as const, error };
  }
};

export const getUserNotifications = async (userId: string) => {
  try {
    const notificationsQuery = query(
      collection(db, "notifications"),
      where("userId", "==", userId),
    );
    const querySnapshot = await getDocs(notificationsQuery);

    const notifications = querySnapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }) as any)
      .sort((a: any, b: any) => {
        const aTime = a.createdAt?.toDate?.()?.getTime() ?? 0;
        const bTime = b.createdAt?.toDate?.()?.getTime() ?? 0;
        return bTime - aTime;
      });

    // Label older agency messages once, so the Inbox badge's count query
    // (which filters on `type`) finds them too. Waited for, so a badge
    // recount straight after this sees them in the right tab - but not for
    // long: a write never finishes while the device is offline, and the list
    // itself is already loaded.
    const unlabelled = notifications.filter(
      (n: any) => !n.type && isAgencyMessage(n),
    );
    if (unlabelled.length > 0) {
      await Promise.race([
        Promise.all(
          unlabelled.map((n: any) => {
            n.type = "message";
            return updateDoc(doc(db, "notifications", n.id), {
              type: "message",
            }).catch(() => {});
          }),
        ),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    }

    return { success: true, data: notifications };
  } catch (error) {
    console.error("Error getting user notifications:", error);
    return { success: false, error };
  }
};

export const markNotificationRead = async (notificationId: string) => {
  try {
    await updateDoc(doc(db, "notifications", notificationId), { read: true });
    return { success: true };
  } catch (error) {
    console.error("Error marking notification read:", error);
    return { success: false, error };
  }
};

export const deleteNotification = async (notificationId: string) => {
  try {
    await deleteDoc(doc(db, "notifications", notificationId));
    return { success: true };
  } catch (error) {
    console.error("Error deleting notification:", error);
    return { success: false, error };
  }
};

// `kind` limits it to the Inbox's agency messages or to the other
// notifications, so each tab's "Mark all as read" leaves the other alone.
export const markAllNotificationsRead = async (
  userId: string,
  kind?: "messages" | "notifications",
) => {
  try {
    const result = await getUserNotifications(userId);
    if (!result.success || !result.data) {
      return { success: false, error: result.error };
    }
    const unread = (result.data as any[]).filter(
      (n) =>
        !n.read &&
        (!kind || (kind === "messages") === isAgencyMessage(n)),
    );
    await Promise.all(
      unread.map((n) =>
        updateDoc(doc(db, "notifications", n.id), { read: true }),
      ),
    );
    return { success: true };
  } catch (error) {
    console.error("Error marking all notifications read:", error);
    return { success: false, error };
  }
};

export const deleteIncidentReport = async (incidentId: string) => {
  try {
    // The video first: deleting it is permission-checked against the
    // incident, and it's what takes up the free plan's storage. A failure
    // here shouldn't stop the report itself from being deleted.
    try {
      await deleteIncidentVideo(incidentId);
    } catch (videoError) {
      console.warn("Couldn't delete the incident's stored video:", videoError);
    }
    const incidentRef = doc(db, "incidents", incidentId);
    await deleteDoc(incidentRef);
    return { success: true };
  } catch (error) {
    console.error("Error deleting incident report:", error);
    return { success: false, error };
  }
};

// Admin Services
export const getAllUsers = async () => {
  try {
    const usersQuery = query(
      collection(db, "users"),
      orderBy("createdAt", "desc"),
    );
    const querySnapshot = await getDocs(usersQuery);

    const users = querySnapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    return { success: true, data: users };
  } catch (error) {
    console.error("Error getting all users:", error);
    return { success: false, error };
  }
};

// Only admins are scoped to an agency - any other role has the field removed,
// so a demoted admin cannot keep reading that agency's inbox (see the
// callerAgency() check in firestore.rules). Only super admins may write this.
export const updateUserRole = async (
  uid: string,
  role: string,
  agency?: Agency,
) => {
  try {
    const userRef = doc(db, "users", uid);
    await updateDoc(userRef, {
      role,
      agency: role === "admin" && agency ? agency : deleteField(),
    });
    return { success: true };
  } catch (error) {
    console.error("Error updating user role:", error);
    return { success: false, error };
  }
};

// Statistics Services
export const getIncidentStatistics = async (agency?: string) => {
  try {
    const allIncidentsResult = await getAllIncidents(1000, agency);
    if (!allIncidentsResult.success) {
      return { success: false, error: allIncidentsResult.error };
    }

    const hazards = allIncidentsResult.data ?? [];

    const stats = {
      total: hazards.length,
      pending: hazards.filter((h: any) => h.status === "pending").length,
      inProgress: hazards.filter((h: any) => h.status === "in_progress").length,
      resolved: hazards.filter((h: any) => h.status === "resolved").length,
      thisMonth: hazards.filter((h: any) => {
        const createdAt = h.createdAt.toDate();
        const now = new Date();
        return (
          createdAt.getMonth() === now.getMonth() &&
          createdAt.getFullYear() === now.getFullYear()
        );
      }).length,
    };

    return { success: true, data: stats };
  } catch (error) {
    console.error("Error getting incident statistics:", error);
    return { success: false, error };
  }
};
