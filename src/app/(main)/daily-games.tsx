import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DailyGameEntry, DailyGameFeedback } from '../../components/daily-game/DailyGameEntry';
import { DailyGameQuestion } from '../../components/daily-game/DailyGameQuestion';
import { DailyGameResults } from '../../components/daily-game/DailyGameResults';
import { currentTheme as theme } from '../../constants/Colors';
import { useDailyGame } from '../../hooks/useDailyGame';

export default function DailyGamesScreen() {
  const game = useDailyGame(true);
  const backToGames = () => router.replace('/(main)/(drawer)/(tabs)/game');
  return <SafeAreaView edges={['bottom']} style={[styles.container, { backgroundColor: theme.background }]}>
    {game.attempt && game.questionPackage ? <>
      {game.hasError ? <View style={styles.feedback}>
        <DailyGameFeedback busy={game.busy} hasError={game.hasError} onRetry={() => { game.reload(); }} />
      </View> : null}
      {game.attempt.completedAt !== null
        ? <DailyGameResults questionPackage={game.questionPackage} attempt={game.attempt} onBack={backToGames} />
        : <DailyGameQuestion questionPackage={game.questionPackage} attempt={game.attempt} now={game.now}
          busy={game.busy || game.hasError} onAnswer={game.answer} />}
    </> : <ScrollView contentContainerStyle={styles.feedback}>
      <DailyGameEntry film={game.questionPackage?.copy.film ?? null} attempt={null} busy={game.busy} hasError={game.hasError}
        onPlay={() => { game.start(); }} onRetry={() => { game.reload(); }} />
    </ScrollView>}
  </SafeAreaView>;
}

const styles = StyleSheet.create({ container: { flex: 1 }, feedback: { padding: 20 } });
