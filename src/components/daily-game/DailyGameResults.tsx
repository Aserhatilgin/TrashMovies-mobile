import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';
import type { CompletedGame, GameIssue, GameProgress } from '../../features/daily-game/scoredGame';
import { DailyGameFeedback } from './DailyGameEntry';
import { GameProgressDetails } from './GameProgressDetails';
import { GameAnswerCounts } from './GameAnswerCounts';
import { formatScheduledDate } from '../../utils/istanbulDate';

export function DailyGameResults({ result, summary, onBack }: {
  result: CompletedGame;
  summary?: { progress: GameProgress | null; busy: boolean; error: GameIssue | null; reload: () => void };
  onBack: () => void;
}) {
  return <ScrollView testID={summary ? 'daily-game-results' : 'history-result'} contentContainerStyle={styles.content}>
    <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
      {summary ? lang.dailyGame.resultTitle : formatScheduledDate(result.playDay)}
    </Text>
    <Text style={[styles.subtitle, { color: theme.mutedText }]}>{result.film}</Text>
    <GameAnswerCounts result={result} />
    <Text style={[styles.subtitle, { color: theme.mutedText }]}>{result.finishReason === 'answered_all' ? lang.dailyGame.finished : lang.dailyGame.timedOut}</Text>
    <View style={[styles.review, { backgroundColor: theme.inputBg, borderColor: theme.inputBorder }]}>
      <View style={styles.scoreRow}>
        <Text style={[styles.label, { color: theme.mutedText }]}>{lang.game.earnedPoints}</Text>
        <Text testID="daily-game-earned" style={[styles.answer, { color: theme.primary }]}>{result.points}</Text>
      </View>
      {summary && (summary.progress && !summary.busy && !summary.error ? <>
        <View style={styles.scoreRow}>
          <Text style={[styles.label, { color: theme.mutedText }]}>{lang.game.totalPoints}</Text>
          <Text testID="daily-game-total" style={[styles.answer, { color: theme.text }]}>{summary.progress.totalPoints}</Text>
        </View>
        <GameProgressDetails progress={summary.progress} testID="daily-game" />
      </> : <DailyGameFeedback busy={summary.busy} error={summary.error} onRetry={summary.reload} />)}
    </View>
    {result.review.map((question, index) =>
      <View key={question.questionId} testID={`daily-game-review-${index}`} style={[styles.review, { backgroundColor: theme.inputBg, borderColor: theme.inputBorder }]}>
        <Text style={[styles.prompt, { color: theme.text }]}>{question.prompt}</Text>
        <Text style={[styles.label, { color: theme.mutedText }]}>{lang.dailyGame.yourAnswer}</Text>
        <Text style={[styles.answer, { color: theme.text }]}>{question.selectedOption === null ? lang.dailyGame.notAnswered : question.options[question.selectedOption]}</Text>
        <Text style={[styles.label, { color: theme.mutedText }]}>{lang.dailyGame.correctAnswer}</Text>
        <Text style={[styles.answer, { color: theme.text }]}>{question.options[question.correctOption]}</Text>
        <Text style={[styles.explanation, { color: theme.mutedText }]}>{question.explanation}</Text>
      </View>
    )}
    <Pressable accessibilityRole="button" onPress={onBack} style={[styles.back, { backgroundColor: theme.primary }]}>
      <Text style={[styles.answer, { color: theme.text }]}>{summary ? lang.dailyGame.backToGames : lang.gameHistory.back}</Text>
    </Pressable>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 40, gap: 18 }, title: { fontSize: 26, fontWeight: '800' }, subtitle: { fontSize: 16 },
  label: { fontSize: 13, lineHeight: 20 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  review: { padding: 18, borderWidth: 1, borderRadius: 16, gap: 8 }, prompt: { fontSize: 18, lineHeight: 26, fontWeight: '700', marginBottom: 4 },
  answer: { fontSize: 16, lineHeight: 23, fontWeight: '600' }, explanation: { fontSize: 14, lineHeight: 22, marginTop: 6 },
  back: { minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', padding: 12 },
});
