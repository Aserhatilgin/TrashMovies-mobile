import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';
import type { GameHistoryItem } from '../../features/daily-game/gameHistory';
import { formatScheduledDate } from '../../utils/istanbulDate';
import { ProfileCard } from '../ProfileCard';
import { GameAnswerCounts } from './GameAnswerCounts';

export function GameHistoryCard({ item, onOpen, index }: {
  item: GameHistoryItem;
  onOpen: () => void;
  index: number;
}) {
  const daily = item.gameKey === 'daily_game';
  return (
    <Pressable testID={`history-card-${index}`} accessibilityRole="button" onPress={onOpen}>
      <ProfileCard style={styles.card}>
        <View style={styles.row}>
          <Ionicons name="game-controller-outline" size={19} color={theme.primary} />
          <Text style={styles.type}>{daily ? lang.game.dailyTitle : lang.gameHistory.otherGame}</Text>
          <Text style={styles.date}>{formatScheduledDate(item.playDay)}</Text>
        </View>
        <View style={styles.row}>
          {item.film && <Text style={styles.film}>{item.film}</Text>}
          <Text style={styles.points}>{lang.gameHistory.points.replace('{points}', String(item.points))}</Text>
          <Ionicons name="chevron-forward" size={18} color={theme.mutedText} />
        </View>
        <View style={styles.counts}>
          <GameAnswerCounts result={item} compact />
        </View>
      </ProfileCard>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  type: { flex: 1, fontSize: 14, fontWeight: '600', color: theme.text },
  date: { fontSize: 13, color: theme.mutedText },
  film: { flex: 1, fontSize: 18, fontWeight: '700', color: theme.text },
  points: { fontSize: 16, fontWeight: '700', color: theme.primary },
  counts: { borderTopWidth: 1, borderTopColor: theme.inputBorder, paddingTop: 12 },
});
