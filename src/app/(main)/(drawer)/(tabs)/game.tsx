import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { currentTheme as theme } from '../../../../constants/Colors';
import { currentLang as lang } from '../../../../constants/Translations';
import { DailyGameEntry, DailyGameFeedback } from '../../../../components/daily-game/DailyGameEntry';
import { GameProgressDetails } from '../../../../components/daily-game/GameProgressDetails';
import { useDailyGame } from '../../../../hooks/useDailyGame';
import { useGameProgress } from '../../../../hooks/useGameProgress';

const HORIZONTAL_PADDING = 20;
const CARD_GAP = 12;

export default function GameScreen() {
  const game = useDailyGame();
  const { progress, error, busy, reload } = useGameProgress();
  const opening = useRef(false);
  useFocusEffect(useCallback(() => { opening.current = false; }, []));
  const openGame = async () => {
    if (opening.current) return;
    opening.current = true;
    const attemptId = await game.open();
    if (attemptId) router.push({ pathname: '/(main)/daily-games', params: { attemptId } });
    else opening.current = false;
  };
  const { width } = useWindowDimensions();
  const cardWidth = (width - HORIZONTAL_PADDING * 2 - CARD_GAP) / 2;
  const games = [
    { title: lang.game.guessMovie, icon: 'film-outline' },
    { title: lang.game.posterQuiz, icon: 'image-outline' },
    { title: lang.game.trueFalse, icon: 'checkmark-done-outline' },
    { title: lang.game.findActor, icon: 'people-outline' },
  ] as const;

  return (
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.content}>
      <View style={[styles.scoreCard, { backgroundColor: theme.inputBg, borderColor: theme.inputBorder }]}>
        <View style={styles.scoreInfo}>
          <Text style={[styles.scoreLabel, { color: theme.text }]}>{lang.game.score}</Text>
          {progress ? <GameProgressDetails progress={progress} testID="game-progress" /> : null}
          {!progress || error ? <DailyGameFeedback busy={busy} error={error} onRetry={reload} /> : null}
        </View>
        <Text testID="game-total-points" style={[styles.scoreValue, { color: theme.primary }]}>{progress?.totalPoints ?? lang.profile.pendingValue}</Text>
      </View>

      <DailyGameEntry snapshot={game.snapshot} busy={game.busy} error={game.error} onPlay={() => { void openGame(); }} onRetry={game.reload} />

      <Text style={[styles.sectionTitle, { color: theme.text }]}>{lang.game.allGames}</Text>
      <View style={styles.grid}>
        {games.map((game) => (
          <View
            key={game.title}
            style={[styles.gameCard, { width: cardWidth, backgroundColor: theme.inputBg, borderColor: theme.inputBorder }]}
          >
            <View style={[styles.gameIcon, { backgroundColor: theme.background }]}>
              <Ionicons name={game.icon} size={36} color={theme.primary} />
            </View>
            <Text style={[styles.gameTitle, { color: theme.text }]}>{game.title}</Text>
            <Text style={[styles.comingSoon, { color: theme.mutedText }]}>{lang.game.comingSoon}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: HORIZONTAL_PADDING, paddingTop: 20, paddingBottom: 32, gap: 18 },
  scoreCard: { borderWidth: 1, borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scoreLabel: { fontSize: 16, fontWeight: '700' },
  scoreInfo: { flex: 1, gap: 4 },
  scoreValue: { fontSize: 30, fontWeight: '800' },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: CARD_GAP },
  gameCard: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 8 },
  gameIcon: { height: 92, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  gameTitle: { fontSize: 15, fontWeight: '700' },
  comingSoon: { fontSize: 12 },
});
