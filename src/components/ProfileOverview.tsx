import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';

import { AVATAR_CATALOG } from '../constants/Avatars';
import { currentTheme as theme } from '../constants/Colors';
import { currentLang as lang } from '../constants/Translations';
import type { GameProgress } from '../features/daily-game/scoredGame';
import { levelPercent, successPercent, type ProfileStats } from '../features/profile/profileStats';
import type { UserDomainProfile } from '../services/userDomain';
import { GameProgressDetails } from './daily-game/GameProgressDetails';
import { ProfileCard } from './ProfileCard';

export function ProfileIdentity({ profile }: { profile: UserDomainProfile }) {
  const name = profile.displayName?.trim() || lang.profile.fallbackName;
  const avatar = AVATAR_CATALOG.find(option => option.key === profile.avatarKey);
  return (
    <View style={styles.identity}>
      {avatar ? (
        <Image testID="profile-avatar" source={avatar.image} style={styles.avatar} />
      ) : (
        <View style={[styles.avatar, styles.initials]}>
          <Text style={styles.name}>{name.slice(0, 1).toUpperCase()}</Text>
        </View>
      )}
      <Text testID="profile-name" style={[styles.name, styles.grow]}>{name}</Text>
    </View>
  );
}

function Loading() {
  return <ActivityIndicator testID="profile-loading" accessibilityLabel={lang.profile.loading} color={theme.primary} />;
}

export function ProfileLevel({ progress, loading }: { progress: GameProgress | null; loading: boolean }) {
  const percent = progress ? levelPercent(progress) : 0;
  return (
    <ProfileCard style={styles.level}>
      <View style={styles.header}>
        <Ionicons name="trophy-outline" color={theme.primary} size={22} />
        <Text style={[styles.label, styles.grow]}>{lang.game.totalPoints}</Text>
        {progress && <Text testID="profile-game-total" style={styles.points}>{progress.totalPoints}</Text>}
      </View>
      {progress ? (
        <>
          <GameProgressDetails progress={progress} testID="profile-game" />
          <View testID="profile-progress" accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }} style={styles.track}>
            <View style={[styles.fill, { width: `${percent}%` }]} />
          </View>
        </>
      ) : loading ? <Loading /> : <Text style={styles.label}>{lang.profile.pendingValue}</Text>}
    </ProfileCard>
  );
}

interface StatProps {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string | number | null;
  loading: boolean;
  testID: string;
}

function Stat({ icon, label, value, loading, testID }: StatProps) {
  return (
    <ProfileCard style={styles.stat}>
      <View style={styles.header}>
        <Ionicons name={icon} size={19} color={theme.primary} />
        <Text style={[styles.label, styles.grow]}>{label}</Text>
      </View>
      {loading ? <Loading /> : (
        <Text testID={testID} style={styles.value}>{value ?? lang.profile.pendingValue}</Text>
      )}
    </ProfileCard>
  );
}

interface StatisticsProps {
  stats: ProfileStats | null;
  loading: boolean;
  streak: number | null;
  streakLoading: boolean;
}

export function ProfileStatistics({ stats, loading, streak, streakLoading }: StatisticsProps) {
  const rate = stats ? successPercent(stats) : null;
  return (
    <View style={styles.grid}>
      <View style={styles.row}>
        <Stat icon="game-controller-outline" label={lang.profile.gamesPlayed} testID="profile-games"
          value={stats?.gamesPlayed ?? null} loading={loading} />
        <Stat icon="checkmark-circle-outline" label={lang.profile.successRate} testID="profile-success"
          value={rate === null ? null : lang.profile.percent.replace('{value}', String(rate))} loading={loading} />
      </View>
      <View style={styles.row}>
        <Stat icon="flame-outline" label={lang.profile.dailyStreak} testID="profile-streak"
          value={streak === null ? null : lang.profile.streakDays.replace('{count}', String(streak))} loading={streakLoading} />
        <Stat icon="film-outline" label={lang.profile.watchedMovies} testID="profile-watched"
          value={stats?.watchedMovies ?? null} loading={loading} />
      </View>
      {stats?.gamesPlayed === 0 && <Text style={styles.label}>{lang.profile.noGames}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 66, height: 66, borderRadius: 33, borderWidth: 2, borderColor: theme.inputBorder },
  initials: { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.primary },
  name: { color: theme.text, fontSize: 23, fontWeight: '800' },
  grow: { flex: 1 },
  level: { gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  label: { fontSize: 13, color: theme.mutedText },
  points: { fontSize: 24, fontWeight: '800', color: theme.text },
  track: { height: 8, borderRadius: 4, backgroundColor: theme.inputBorder, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: theme.primary },
  grid: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, gap: 8, padding: 13, justifyContent: 'space-between' },
  value: { color: theme.text, fontSize: 22, fontWeight: '700' },
});
