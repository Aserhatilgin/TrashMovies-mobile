import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';
import type { DailyGameAttempt } from '../../features/daily-game/model';

export function DailyGameFeedback({ busy, hasError, onRetry }: { busy: boolean; hasError: boolean; onRetry: () => void }) {
  if (hasError) return <View style={styles.feedback}>
    <Text accessibilityRole="alert" style={[styles.subtitle, { color: theme.text }]}>{lang.dailyGame.loadError}</Text>
    <Pressable accessibilityRole="button" onPress={onRetry} disabled={busy} style={styles.retry}>
      <Text style={{ color: theme.primary }}>{lang.dailyGame.retry}</Text>
    </Pressable>
  </View>;
  if (busy) return <ActivityIndicator accessibilityLabel={lang.dailyGame.loading} color={theme.primary} />;
  return null;
}

interface EntryProps {
  film: string | null;
  attempt: DailyGameAttempt | null;
  busy: boolean;
  hasError: boolean;
  onPlay: () => void;
  onRetry: () => void;
}
export function DailyGameEntry({ film, attempt, busy, hasError, onPlay, onRetry }: EntryProps) {
  const action = attempt?.completedAt != null ? lang.dailyGame.results : attempt ? lang.dailyGame.resume : lang.dailyGame.start;
  return <View style={[styles.card, { backgroundColor: theme.inputBg, borderColor: theme.primary }]}>
    <View style={[styles.icon, { backgroundColor: theme.background }]}>
      <Ionicons name="game-controller-outline" size={52} color={theme.primary} />
    </View>
    <Text style={[styles.title, { color: theme.text }]}>{lang.game.dailyTitle}</Text>
    {film ? <>
      <Text testID="daily-game-film" style={[styles.filmTitle, { color: theme.text }]}>{film}</Text>
      <Text style={[styles.subtitle, { color: theme.mutedText }]}>{lang.dailyGame.details}</Text>
      <Text style={[styles.subtitle, { color: theme.mutedText }]}>{lang.dailyGame.description}</Text>
    </> : !busy && !hasError ? <Text style={[styles.subtitle, { color: theme.text }]}>{lang.dailyGame.notReady}</Text> : null}
    <DailyGameFeedback busy={busy} hasError={hasError} onRetry={onRetry} />
    {film && !hasError ? <Pressable testID="daily-game-play" accessibilityRole="button" disabled={busy}
      onPress={onPlay} style={({ pressed }) => [styles.button, { backgroundColor: theme.primary, opacity: busy ? 0.5 : pressed ? 0.8 : 1 }]}>
      <Text style={[styles.buttonText, { color: theme.text }]}>{action}</Text>
      <Ionicons name="arrow-forward" size={20} color={theme.text} />
    </Pressable> : null}
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 14 },
  icon: { height: 110, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 23, fontWeight: '800' },
  filmTitle: { fontSize: 21, fontWeight: '700' }, subtitle: { fontSize: 14, lineHeight: 21 },
  button: { minHeight: 50, borderRadius: 12, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  buttonText: { fontSize: 16, fontWeight: '700' }, feedback: { gap: 8 },
  retry: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
});
