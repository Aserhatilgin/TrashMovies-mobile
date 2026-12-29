import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text } from 'react-native';
import { useSelector } from 'react-redux';
import { GameHistoryCard } from '../../../components/daily-game/GameHistoryCard';
import { HistoryFeedback } from '../../../components/daily-game/HistoryFeedback';
import { currentTheme as theme } from '../../../constants/Colors';
import { currentLang as lang } from '../../../constants/Translations';
import { useGameHistory } from '../../../hooks/useGameHistory';
import type { RootState } from '../../../store';

export default function GameHistoryScreen() {
  const { user, sessionGeneration } = useSelector((state: RootState) => state.auth);
  return user ? <HistoryList key={sessionGeneration} userId={user.id} /> : null;
}

function HistoryList({ userId }: { userId: string }) {
  const { items, status, hasMore, loadMore, retry } = useGameHistory(userId);
  const error = items.length ? lang.gameHistory.moreError : lang.gameHistory.loadError;
  const footer = status !== 'ready'
    ? <HistoryFeedback error={status === 'error' ? error : undefined} retry={retry} />
    : hasMore ? (
      <Pressable testID="history-more" accessibilityRole="button" style={styles.more} onPress={loadMore}>
        <Text style={styles.action}>{lang.gameHistory.more}</Text>
      </Pressable>
    ) : null;

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={item => item.attemptId}
      renderItem={({ item, index }) => (
        <GameHistoryCard item={item} index={index} onOpen={() => router.push({
          pathname: '/(main)/game-history/[attemptId]', params: { attemptId: item.attemptId },
        })} />
      )}
      ListFooterComponent={footer}
      ListEmptyComponent={status === 'ready'
        ? <Text testID="history-empty" style={styles.empty}>{lang.gameHistory.empty}</Text> : null}
    />
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: theme.background },
  content: { padding: 20, paddingBottom: 40, gap: 14 },
  empty: { textAlign: 'center', color: theme.mutedText, paddingTop: 24 },
  more: { alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  action: { color: theme.primary, fontSize: 16, fontWeight: '700' },
});
