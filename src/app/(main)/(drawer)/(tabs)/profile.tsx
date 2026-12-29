import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';

import { ProfileCard } from '../../../../components/ProfileCard';
import { ProfileIdentity, ProfileLevel, ProfileStatistics } from '../../../../components/ProfileOverview';
import { currentTheme as theme } from '../../../../constants/Colors';
import { currentLang as lang } from '../../../../constants/Translations';
import { useActivitySummary } from '../../../../hooks/useActivitySummary';
import { useGameProgress } from '../../../../hooks/useGameProgress';
import { useProfileStats } from '../../../../hooks/useProfileStats';
import { supabase } from '../../../../lib/supabase';
import type { AppDispatch, RootState } from '../../../../store';
import { refreshActivitySummary } from '../../../../store/activitySlice';
import { clearAuth } from '../../../../store/authSlice';

const menu = [
  { label: lang.profile.movieTaste, icon: 'heart-outline', route: '/(main)/movie-taste' },
  { label: lang.profile.savedMovies, icon: 'bookmark-outline', route: '/(main)/saved-movies' },
  { label: lang.profile.gameHistory, icon: 'time-outline', route: '/(main)/game-history' },
  { label: lang.profile.settings, icon: 'settings-outline' },
] as const;

export default function ProfileScreen() {
  const dispatch = useDispatch<AppDispatch>();
  const profile = useSelector((state: RootState) => state.userDomain.profile);
  const activity = useActivitySummary();
  const game = useGameProgress();
  const statistics = useProfileStats();

  const retry = () => {
    if (game.error) game.reload();
    if (statistics.hasError) statistics.reload();
    if (activity.hasError && profile) void dispatch(refreshActivitySummary(profile.id));
  };

  const handleLogout = async (): Promise<void> => {
    const { error } = await supabase.auth.signOut();
    if (!error) dispatch(clearAuth());
  };

  if (!profile) return null;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <ProfileIdentity profile={profile} />
      <ProfileLevel progress={game.error ? null : game.progress} loading={game.busy || !game.error} />
      <ProfileStatistics
        stats={statistics.stats}
        loading={statistics.loading}
        streak={activity.hasError ? null : activity.summary?.currentStreak ?? null}
        streakLoading={activity.isLoading}
      />
      {(game.error || statistics.hasError || activity.hasError) && (
        <ProfileCard style={styles.feedback}>
          <Text accessibilityRole="alert" style={styles.message}>{lang.profile.loadError}</Text>
          <Pressable accessibilityRole="button" testID="profile-retry" onPress={retry} style={styles.retry}>
            <Text style={styles.action}>{lang.profile.retry}</Text>
          </Pressable>
        </ProfileCard>
      )}

      <ProfileCard style={styles.menu}>
        {menu.map((item, index) => {
          const route = 'route' in item ? item.route : undefined;
          const color = route ? theme.text : theme.mutedText;
          return (
            <Pressable key={item.label} accessibilityRole="button" disabled={!route}
              accessibilityState={{ disabled: !route }} onPress={route ? () => router.push(route) : undefined}
              style={[styles.row, index > 0 && styles.divider]}>
              <Ionicons name={item.icon} size={21} color={color} />
              <Text style={[styles.item, { color }]}>{item.label}</Text>
              {route ? <Ionicons name="chevron-forward" size={18} color={theme.mutedText} />
                : <Text style={styles.comingSoon}>{lang.game.comingSoon}</Text>}
            </Pressable>
          );
        })}
      </ProfileCard>

      {__DEV__ && (
        <ProfileCard>
          <Text style={styles.comingSoon}>{lang.profile.developer}</Text>
          <Pressable accessibilityRole="button" onPress={() => router.push('/(onboarding)?preview=1')} style={styles.row}>
            <Ionicons name="film-outline" size={20} color={theme.text} />
            <Text style={styles.item}>{lang.onboarding.preview}</Text>
          </Pressable>
        </ProfileCard>
      )}
      <Pressable accessibilityRole="button" style={styles.logout} onPress={handleLogout}>
        <Ionicons name="log-out-outline" size={20} color={theme.primary} />
        <Text style={styles.action}>{lang.profile.logout}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: theme.background },
  content: { padding: 20, paddingBottom: 32, gap: 16 },
  menu: { paddingVertical: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: theme.inputBorder },
  item: { flex: 1, fontSize: 15, fontWeight: '600', color: theme.text },
  comingSoon: { fontSize: 13, color: theme.mutedText },
  feedback: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  message: { flex: 1, color: theme.text, fontSize: 14 },
  retry: { minHeight: 44, justifyContent: 'center' },
  action: { color: theme.primary, fontSize: 15, fontWeight: '700' },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48,
    borderRadius: 12, borderWidth: 1, borderColor: theme.primary, backgroundColor: theme.inputBg },
});
