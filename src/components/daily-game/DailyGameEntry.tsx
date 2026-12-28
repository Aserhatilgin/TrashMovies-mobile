import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';
import { isGameAttempt, type GameIssue, type ScoredGameSnapshot } from '../../features/daily-game/scoredGame';

const errorMessages: Record<GameIssue, string> = {
  network: lang.dailyGame.networkError,
  session: lang.dailyGame.sessionError,
  load: lang.dailyGame.loadError,
  save: lang.dailyGame.saveError,
  backendUnavailable: lang.dailyGame.backendUnavailable,
};

export function DailyGameFeedback({ busy, error, onRetry }: { busy: boolean; error: GameIssue | null; onRetry: () => void }) {
  if (error) return <View style={styles.feedback}>
    <Text accessibilityRole="alert" style={[styles.subtitle, { color: theme.text }]}>{errorMessages[error]}</Text>
    <Pressable testID="daily-game-retry" accessibilityRole="button" onPress={onRetry} disabled={busy} style={styles.retry}>
      <Text style={{ color: theme.primary }}>{lang.dailyGame.retry}</Text>
    </Pressable>
  </View>;
  if (busy) return <ActivityIndicator accessibilityLabel={lang.dailyGame.loading} color={theme.primary} />;
  return null;
}

interface EntryProps {
  snapshot: ScoredGameSnapshot | null;
  busy: boolean;
  error: GameIssue | null;
  onPlay: () => void;
  onRetry: () => void;
}
function statusLabel(snapshot: ScoredGameSnapshot | null) {
  if (snapshot?.status === 'unavailable') {
    switch (snapshot.availability) {
      case 'legacy':
      case 'activation_pending': return lang.dailyGame.inactive;
      case 'paused': return lang.dailyGame.paused;
      case 'package_missing': return lang.dailyGame.notReady;
    }
  }
  if (snapshot?.status === 'day_changed') return lang.dailyGame.dayChanged;
  if (snapshot?.status === 'not_found') return lang.dailyGame.attemptMissing;
  return lang.dailyGame.notReady;
}
export function DailyGameEntry({ snapshot, busy, error, onPlay, onRetry }: EntryProps) {
  const film = snapshot && 'film' in snapshot ? snapshot.film : null;
  const action = snapshot?.status === 'completed' ? lang.dailyGame.results
    : isGameAttempt(snapshot) ? lang.dailyGame.resume : lang.dailyGame.start;
  return <View style={[styles.card, { backgroundColor: theme.inputBg, borderColor: theme.primary }]}>
    <View style={[styles.icon, { backgroundColor: theme.background }]}>
      <Ionicons name="game-controller-outline" size={52} color={theme.primary} />
    </View>
    <Text style={[styles.title, { color: theme.text }]}>{lang.game.dailyTitle}</Text>
    {film ? <>
      <Text testID="daily-game-film" style={[styles.filmTitle, { color: theme.text }]}>{film}</Text>
      <Text style={[styles.subtitle, { color: theme.mutedText }]}>{lang.dailyGame.details}</Text>
      <Text style={[styles.subtitle, { color: theme.mutedText }]}>{lang.dailyGame.description}</Text>
    </> : !busy && !error ? <Text style={[styles.subtitle, { color: theme.text }]}>{statusLabel(snapshot)}</Text> : null}
    <DailyGameFeedback busy={busy} error={error} onRetry={onRetry} />
    {film && !error ? <Pressable testID="daily-game-play" accessibilityRole="button" disabled={busy}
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
