import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DailyGameEntry, DailyGameFeedback } from '../../components/daily-game/DailyGameEntry';
import { DailyGameQuestion } from '../../components/daily-game/DailyGameQuestion';
import { DailyGameResults } from '../../components/daily-game/DailyGameResults';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';
import { useDailyGame } from '../../hooks/useDailyGame';
import { useGameProgress } from '../../hooks/useGameProgress';

export default function DailyGamesScreen() {
  const params = useLocalSearchParams<{ attemptId?: string }>();
  const attemptId = typeof params.attemptId === 'string' ? params.attemptId : null;
  const game = useDailyGame(attemptId);
  const progress = useGameProgress();
  const { snapshot } = game;
  const backToGames = () => router.replace('/(main)/(drawer)/(tabs)/game');
  const open = async () => {
    const id = await game.open();
    if (id) router.setParams({ attemptId: id });
  };
  return <SafeAreaView edges={['bottom']} style={[styles.container, { backgroundColor: theme.background }]}>
    {snapshot?.status === 'completed' ? <DailyGameResults result={snapshot} progress={progress.progress}
      progressBusy={progress.busy} progressError={progress.error} onRetryProgress={progress.reload} onBack={backToGames} />
      : snapshot?.status === 'active' ? <>
        {game.error ? <View style={styles.feedback}>
          <DailyGameFeedback busy={game.busy} error={game.error} onRetry={game.reload} />
        </View> : null}
        <DailyGameQuestion film={snapshot.film} question={snapshot.question} questionCount={snapshot.questionCount}
          seconds={game.seconds} busy={game.busy || game.answerLocked || game.error !== null} onAnswer={game.answer} />
      </> : snapshot?.status === 'expired_pending' ? <View style={styles.feedback}>
        <Text style={{ color: theme.text }}>{lang.dailyGame.settling}</Text>
        <DailyGameFeedback busy={game.busy} error={game.error} onRetry={game.reload} />
      </View> : <ScrollView contentContainerStyle={styles.feedback}>
        <DailyGameEntry snapshot={snapshot} busy={game.busy} error={game.error} onPlay={() => { void open(); }} onRetry={game.reload} />
        {attemptId ? <Pressable accessibilityRole="button" style={styles.back} onPress={backToGames}>
          <Text style={{ color: theme.primary }}>{lang.dailyGame.backToGames}</Text>
        </Pressable> : null}
      </ScrollView>}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1 }, feedback: { padding: 20, gap: 12 },
  back: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
});
