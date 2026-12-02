import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';
import { gameResult, type DailyGameAttempt } from '../../features/daily-game/model';
import type { DailyGameQuestionPackage } from '../../features/daily-game/questionPackage';

export function DailyGameResults({ questionPackage, attempt, onBack }: {
  questionPackage: DailyGameQuestionPackage; attempt: DailyGameAttempt; onBack: () => void;
}) {
  const { game, copy } = questionPackage;
  const result = gameResult(attempt, game.questions);
  const counts = [
    { label: lang.dailyGame.correct, count: result.correct, id: 'correct' },
    { label: lang.dailyGame.incorrect, count: result.incorrect, id: 'incorrect' },
    { label: lang.dailyGame.unanswered, count: result.unanswered, id: 'unanswered' },
  ];
  return <ScrollView testID="daily-game-results" contentContainerStyle={styles.content}>
    <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{lang.dailyGame.resultTitle}</Text>
    <Text style={[styles.subtitle, { color: theme.mutedText }]}>{copy.film}</Text>
    <View style={styles.counts}>
      {counts.map(({ label, count, id }) => <View key={id} style={[styles.count, { backgroundColor: theme.inputBg, borderColor: theme.inputBorder }]}>
        <Text testID={`daily-game-${id}`} style={[styles.number, { color: theme.text }]}>{count}</Text>
        <Text style={[styles.label, { color: theme.mutedText }]}>{label}</Text>
      </View>)}
    </View>
    <Text style={[styles.subtitle, { color: theme.mutedText }]}>{attempt.answers.length === game.questions.length ? lang.dailyGame.finished : lang.dailyGame.timedOut}</Text>
    {game.questions.map((definition, index) => {
      const question = copy.questions[definition.id];
      const answer = attempt.answers[index];
      return <View key={definition.id} testID={`daily-game-review-${index}`} style={[styles.review, { backgroundColor: theme.inputBg, borderColor: theme.inputBorder }]}>
        <Text style={[styles.prompt, { color: theme.text }]}>{question.prompt}</Text>
        <Text style={[styles.label, { color: theme.mutedText }]}>{lang.dailyGame.yourAnswer}</Text>
        <Text style={[styles.answer, { color: theme.text }]}>{answer ? question.options[answer.option] : lang.dailyGame.notAnswered}</Text>
        <Text style={[styles.label, { color: theme.mutedText }]}>{lang.dailyGame.correctAnswer}</Text>
        <Text style={[styles.answer, { color: theme.text }]}>{question.options[definition.correctOption]}</Text>
        <Text style={[styles.explanation, { color: theme.mutedText }]}>{question.explanation}</Text>
      </View>;
    })}
    <Pressable accessibilityRole="button" onPress={onBack} style={[styles.back, { backgroundColor: theme.primary }]}>
      <Text style={[styles.answer, { color: theme.text }]}>{lang.dailyGame.backToGames}</Text>
    </Pressable>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 40, gap: 18 }, title: { fontSize: 26, fontWeight: '800' }, subtitle: { fontSize: 16 },
  counts: { flexDirection: 'row', gap: 10 }, count: { flex: 1, alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingVertical: 16, gap: 6 },
  number: { fontSize: 30, fontWeight: '800' }, label: { fontSize: 13, lineHeight: 20 },
  review: { padding: 18, borderWidth: 1, borderRadius: 16, gap: 8 }, prompt: { fontSize: 18, lineHeight: 26, fontWeight: '700', marginBottom: 4 },
  answer: { fontSize: 16, lineHeight: 23, fontWeight: '600' }, explanation: { fontSize: 14, lineHeight: 22, marginTop: 6 },
  back: { minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', padding: 12 },
});
