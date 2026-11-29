import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  agencyColor,
  agencyName,
  agencyShortName,
} from '../../constants/agencies';
import { useAuth } from '../../contexts/AuthContext';
import {
  deleteNotification,
  getUserNotifications,
  isAgencyMessage,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../services/firestoreService';
import { showAlert } from '../../utils/crossPlatformAlert';
import { refreshUnreadBadges } from '../../utils/unreadBadges';
import { useColorScheme } from '../../utils/useColorScheme';

type AgencyMessage = {
  id: string;
  title: string;
  message: string;
  agency?: string | null;
  incidentCategory?: string | null;
  read: boolean;
  createdAt?: { toDate: () => Date };
};

// "Just now", "5m", "3h", "Yesterday", "Mon", then a date.
function formatMessageTime(createdAt?: { toDate: () => Date }) {
  if (!createdAt?.toDate) return '';
  const date = createdAt.toDate();
  const now = new Date();
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m`;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (date >= startOfToday) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const days = Math.ceil((startOfToday.getTime() - date.getTime()) / 86400000);
  if (days <= 1) return 'Yesterday';
  if (days < 7) return date.toLocaleDateString([], { weekday: 'short' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export default function InboxScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [messages, setMessages] = useState<AgencyMessage[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchMessages = useCallback(async () => {
    // Signed out: nothing to load (but keep the spinner while a browser
    // refresh is still restoring the sign-in).
    if (!user) {
      if (!authLoading) setLoading(false);
      return;
    }
    const result = await getUserNotifications(user.uid);
    if (result.success && result.data) {
      setMessages((result.data as AgencyMessage[]).filter(isAgencyMessage));
    }
    setLoading(false);
    // After loading, which also files older messages under the Inbox.
    refreshUnreadBadges();
  }, [user, authLoading]);

  // Re-fetch whenever the tab regains focus, so a message an agency sent
  // while the user was elsewhere in the app shows up.
  useFocusEffect(
    useCallback(() => {
      fetchMessages();
    }, [fetchMessages]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchMessages();
    setRefreshing(false);
  };

  const unreadCount = messages.filter((m) => !m.read).length;

  const markAllRead = () => {
    if (!user) return;
    setMessages((prev) => prev.map((m) => ({ ...m, read: true })));
    markAllNotificationsRead(user.uid, 'messages').then(refreshUnreadBadges);
  };

  const markAsRead = (id: string) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, read: true } : m)));
    markNotificationRead(id).then(refreshUnreadBadges);
  };

  const removeMessage = (id: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
    deleteNotification(id).then(refreshUnreadBadges);
  };

  const openMessage = (item: AgencyMessage) => {
    // Saved here, not only by the message page once it has loaded: coming
    // straight back reloads this list, which would show it unread again.
    if (!item.read) markAsRead(item.id);
    router.push({ pathname: '/notification-detail', params: { id: item.id } });
  };

  const handleLongPress = (item: AgencyMessage) => {
    // The browser's own box has only OK and Cancel, so it can't offer both
    // choices. Opening a message already marks it read.
    if (Platform.OS === 'web') {
      showAlert(agencyName(item.agency), 'Delete this message?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => removeMessage(item.id) },
      ]);
      return;
    }
    showAlert(agencyName(item.agency), 'What would you like to do with this message?', [
      ...(!item.read
        ? [{ text: 'Mark as read', onPress: () => markAsRead(item.id) }]
        : []),
      {
        text: 'Delete',
        style: 'destructive' as const,
        onPress: () => removeMessage(item.id),
      },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  const visibleMessages = filter === 'unread' ? messages.filter((m) => !m.read) : messages;

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? '#000' : '#f5f5f5',
    },
    header: {
      paddingHorizontal: 20,
      paddingTop: 20,
      paddingBottom: 12,
      backgroundColor: isDark ? '#1a1a1a' : '#fff',
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    headerTitle: {
      fontSize: 28,
      fontWeight: '700',
      color: isDark ? '#fff' : '#000',
    },
    headerSubtitle: {
      fontSize: 14,
      color: isDark ? '#888' : '#666',
      marginTop: 4,
    },
    badgeContainer: {
      backgroundColor: '#007AFF',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 12,
      minWidth: 24,
      alignItems: 'center',
    },
    badgeText: {
      color: '#fff',
      fontSize: 12,
      fontWeight: '700',
    },
    markAllText: {
      fontSize: 14,
      color: '#007AFF',
      fontWeight: '600',
    },
    filterRow: {
      flexDirection: 'row',
      paddingHorizontal: 20,
      paddingVertical: 12,
      gap: 10,
    },
    filterButton: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 20,
      backgroundColor: isDark ? '#1f1f1f' : '#fff',
      borderWidth: 1,
      borderColor: isDark ? '#333' : '#e0e0e0',
    },
    filterButtonActive: {
      backgroundColor: '#007AFF',
      borderColor: '#007AFF',
    },
    filterText: {
      fontSize: 13,
      fontWeight: '600',
      color: isDark ? '#fff' : '#333',
    },
    filterTextActive: {
      color: '#fff',
    },
    listContent: {
      paddingHorizontal: 20,
      paddingBottom: 20,
      flexGrow: 1,
    },
    messageItem: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      backgroundColor: isDark ? '#1a1a1a' : '#fff',
      padding: 14,
      borderRadius: 14,
      marginBottom: 10,
      boxShadow: '0px 1px 2px rgba(0, 0, 0, 0.08)',
    },
    messageItemUnread: {
      backgroundColor: isDark ? '#0f2236' : '#EEF5FF',
    },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 12,
    },
    avatarText: {
      color: '#fff',
      fontSize: 11,
      fontWeight: '800',
    },
    messageContent: {
      flex: 1,
      minWidth: 0,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    sender: {
      flex: 1,
      fontSize: 15,
      fontWeight: '600',
      color: isDark ? '#fff' : '#000',
    },
    senderUnread: {
      fontWeight: '800',
    },
    time: {
      fontSize: 12,
      color: isDark ? '#777' : '#999',
    },
    timeUnread: {
      color: '#007AFF',
      fontWeight: '700',
    },
    subject: {
      fontSize: 12,
      color: isDark ? '#999' : '#777',
      marginTop: 2,
    },
    preview: {
      fontSize: 14,
      color: isDark ? '#bbb' : '#444',
      marginTop: 4,
      lineHeight: 19,
    },
    previewUnread: {
      color: isDark ? '#fff' : '#111',
      fontWeight: '500',
    },
    unreadDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: '#007AFF',
      marginLeft: 8,
      marginTop: 6,
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 60,
      paddingHorizontal: 30,
    },
    emptyText: {
      fontSize: 16,
      fontWeight: '600',
      color: isDark ? '#aaa' : '#777',
      marginTop: 12,
    },
    emptySubtext: {
      fontSize: 13,
      color: isDark ? '#666' : '#999',
      marginTop: 6,
      textAlign: 'center',
      lineHeight: 19,
    },
  });

  const renderMessage = ({ item }: { item: AgencyMessage }) => {
    const unread = !item.read;
    const shortName = item.agency ? agencyShortName(item.agency) : null;
    return (
      <TouchableOpacity
        style={[styles.messageItem, unread && styles.messageItemUnread]}
        onPress={() => openMessage(item)}
        onLongPress={() => handleLongPress(item)}
        activeOpacity={0.8}
      >
        <View style={[styles.avatar, { backgroundColor: agencyColor(item.agency) }]}>
          {shortName ? (
            <Text
              style={[styles.avatarText, shortName.length > 4 && { fontSize: 9 }]}
              numberOfLines={1}
            >
              {shortName}
            </Text>
          ) : (
            <Ionicons name="shield-checkmark-outline" size={22} color="#fff" />
          )}
        </View>
        <View style={styles.messageContent}>
          <View style={styles.topRow}>
            <Text style={[styles.sender, unread && styles.senderUnread]} numberOfLines={1}>
              {agencyName(item.agency)}
            </Text>
            <Text style={[styles.time, unread && styles.timeUnread]}>
              {formatMessageTime(item.createdAt)}
            </Text>
          </View>
          <Text style={styles.subject} numberOfLines={1}>
            {item.incidentCategory
              ? `About your ${item.incidentCategory} report`
              : 'About your incident report'}
          </Text>
          <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={2}>
            {item.message}
          </Text>
        </View>
        {unread && <View style={styles.unreadDot} />}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.headerTitle}>Inbox</Text>
            <Text style={styles.headerSubtitle}>Messages from agencies</Text>
          </View>
          {unreadCount > 0 && (
            <View style={styles.badgeContainer}>
              <Text style={styles.badgeText}>{unreadCount}</Text>
            </View>
          )}
        </View>
        {unreadCount > 0 && (
          <TouchableOpacity style={{ alignSelf: 'flex-end', marginTop: 8 }} onPress={markAllRead}>
            <Text style={styles.markAllText}>Mark all as read</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#007AFF" />
        </View>
      ) : (
        <FlatList
          data={visibleMessages}
          renderItem={renderMessage}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <View style={[styles.filterRow, { paddingHorizontal: 0 }]}>
              {(['all', 'unread'] as const).map((value) => (
                <TouchableOpacity
                  key={value}
                  style={[styles.filterButton, filter === value && styles.filterButtonActive]}
                  onPress={() => setFilter(value)}
                >
                  <Text style={[styles.filterText, filter === value && styles.filterTextActive]}>
                    {value === 'all' ? 'All' : `Unread${unreadCount ? ` (${unreadCount})` : ''}`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          }
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#007AFF" />
          }
          ListEmptyComponent={
            <View style={styles.centered}>
              <Ionicons name="mail-open-outline" size={56} color={isDark ? '#444' : '#ccc'} />
              <Text style={styles.emptyText}>
                {filter === 'unread' ? 'No unread messages' : 'No messages yet'}
              </Text>
              <Text style={styles.emptySubtext}>
                When an agency writes to you about one of your reports, the message will appear here.
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}
