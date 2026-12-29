import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import { DailyGameResults } from '../../../components/daily-game/DailyGameResults';
import { HistoryFeedback } from '../../../components/daily-game/HistoryFeedback';
import { currentTheme as theme } from '../../../constants/Colors';
import { currentLang as lang } from '../../../constants/Translations';
import { isAttemptId } from '../../../features/daily-game/gameHistory';
import type { CompletedGame } from '../../../features/daily-game/scoredGame';
import { gameHistoryService } from '../../../services/dailyGame';
import type { RootState } from '../../../store';

export default function GameResultScreen() {
  const { attemptId } = useLocalSearchParams<{ attemptId: string }>();
  const { user, sessionGeneration } = useSelector((state: RootState) => state.auth);
  if (!user) return null;
  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      {isAttemptId(attemptId)
        ? <Result key={`${sessionGeneration}:${attemptId}`} userId={user.id} attemptId={attemptId} />
        : <Unavailable />}
    </SafeAreaView>
  );
}

function Unavailable() {
  return <Text style={styles.unavailable}>{lang.gameHistory.unavailable}</Text>;
}

function Result({ userId, attemptId }: { userId: string; attemptId: string }) {
  const [result, setResult] = useState<CompletedGame | null>();
  const [hasError, setHasError] = useState(false);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    gameHistoryService.result(userId, attemptId, signal).then(value => {
      if (!signal.aborted) setResult(value);
    }).catch(() => {
      if (!signal.aborted) setHasError(true);
    });
    return () => controller.abort();
  }, [userId, attemptId, request]);

  if (result === null) return <Unavailable />;
  if (result) return <DailyGameResults result={result} onBack={() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(main)/game-history');
  }} />;
  return <HistoryFeedback error={hasError ? lang.gameHistory.resultError : undefined} retry={() => {
    setHasError(false);
    setRequest(value => value + 1);
  }} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  unavailable: { padding: 24, color: theme.mutedText, textAlign: 'center' },
});
