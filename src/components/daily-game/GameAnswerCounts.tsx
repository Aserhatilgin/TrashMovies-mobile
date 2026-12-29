import { StyleSheet, Text, View } from 'react-native';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';
import type { CompletedGame } from '../../features/daily-game/scoredGame';

export function GameAnswerCounts({ result, compact = false }: {
  result: Pick<CompletedGame, 'correct' | 'incorrect' | 'unanswered'>;
  compact?: boolean;
}) {
  const counts = [
    { label: lang.dailyGame.correct, count: result.correct, id: 'correct' },
    { label: lang.dailyGame.incorrect, count: result.incorrect, id: 'incorrect' },
    { label: lang.dailyGame.unanswered, count: result.unanswered, id: 'unanswered' },
  ];
  return (
    <View style={styles.counts}>
      {counts.map(({ label, count, id }) => (
        <View key={id} style={compact ? styles.compact : styles.count}>
          <Text testID={compact ? undefined : `daily-game-${id}`} style={compact ? styles.small : styles.number}>
            {count}
          </Text>
          <Text style={styles.label}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  counts: { flexDirection: 'row', gap: 10 },
  count: { flex: 1, alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingVertical: 16, gap: 6,
    backgroundColor: theme.inputBg, borderColor: theme.inputBorder },
  compact: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  small: { fontSize: 16, fontWeight: '700', color: theme.text },
  number: { fontSize: 30, fontWeight: '800', color: theme.text },
  label: { fontSize: 13, lineHeight: 20, color: theme.mutedText },
});
